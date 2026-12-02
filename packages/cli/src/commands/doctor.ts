import path from "node:path";
import { defineCommand } from "citty";
import { feedInstallsRegistry } from "../installs/index.js";
import { assessEnvFile, type EnvFileReport } from "../invariants/env-file-guard.js";
import { assessHooksHealth, type HooksHealthReport } from "../invariants/hooks-health.js";
import {
  CLI_NPM_PACKAGES,
  type CliNpmLatest,
  fetchLatestCliNpmVersion,
  warnIfRunningCliBehindNpm,
} from "../lifecycle/check-updates.js";
import { loadContextConfig } from "../lifecycle/context-config.js";
import { cachedCliNpmLatest } from "../lifecycle/update-notice.js";
import { KIT_VERSION } from "../lifecycle/version.js";
import { loadAgentKitManifest } from "../manifest/index.js";
import {
  assessEnvironment,
  type EnvironmentReport,
  MIN_NODE_VERSION_LABEL,
  readBinVersion,
  resolveBinOnPath,
} from "../readiness/env-checks.js";
import {
  assessInstallHealth,
  type InstallHealthGatherOptions,
  type InstallHealthReport,
  npmLatestCheckAllowed,
  writeInstallHealthSnapshot,
} from "../readiness/install-health.js";
import { createReadinessReport } from "../scanner/readiness.js";
import { executeSafeReadinessFixes, refreshRepositoryProfile } from "../scanner/safe-fixes.js";
import { runScanner } from "../scanner/scan.js";
import { writeReadinessSnapshot } from "../scanner/snapshot.js";
import {
  detectWorkspaceParent,
  type WorkspaceParentDetection,
  workspaceParentAdvisoryLines,
} from "../scanner/workspace-parent.js";
import type { ReadinessReport, SafeReadinessChange } from "../types.js";
import { readJson } from "../utils/fs.js";
import { logger } from "../utils/logger.js";
import { withCliProgress } from "../welcome/visual-kit.js";

export interface DoctorResult {
  report: ReadinessReport;
  safeChanges: SafeReadinessChange[];
  hooks: HooksHealthReport;
  env: EnvironmentReport;
  /** `.env` hygiene: tracked / not gitignored → error; absent with `.env.example` → hint. */
  envFile: EnvFileReport;
  /**
   * Machine install health: global CLI vs npm latest, per-version node
   * manager, stale home-level install, stale registry pin. Read-only; also
   * written to `.cursor/context/install-health.json` for Mission Control.
   */
  install: InstallHealthReport;
  /** Present only when `--refresh-profile` ran: whether the on-disk profile changed. */
  profileRefreshed?: boolean;
  /**
   * Essential checks completed via a last-resort deferral instead of
   * genuinely being ready (the scanner had no action for them). Visible so
   * "onboarding says complete" is never silently the same as "every essential
   * check is actually ready" — see /agent-kit-onboard's "Essential checks
   * cannot be completed by deferral [with an available action]" contract.
   * decisions/2026-07-28_onboarding-completion-nonessential-deferral.md,
   * Amend 2026-09-20 (dogfood/cursor_stack_detection_no_dart_flutter_subdir_override_2026_09_15.md, defect 4/6).
   */
  deferredEssentials: Array<{ checkId: string; reason: string }>;
  /**
   * Present only when cwd is a workspace parent (no kit manifest, but direct
   * child directories that have one). Nothing is written in that case.
   * Hotfix: public issue #96 (parent cwd hides project commands).
   */
  workspaceParent?: WorkspaceParentDetection;
}

interface OnboardingConfigShape {
  onboarding?: {
    deferredItems?: Array<{ checkId?: unknown; reason?: unknown }>;
  };
}

async function readDeferredEssentials(
  rootDir: string,
  report: ReadinessReport,
): Promise<Array<{ checkId: string; reason: string }>> {
  const config = await readJson<OnboardingConfigShape>(
    path.join(rootDir, ".cursor", "context", "config.json"),
  );
  const deferredItems = config?.onboarding?.deferredItems;
  if (!Array.isArray(deferredItems)) return [];
  const essentialIds = new Set(
    report.pillars
      .flatMap((pillar) => pillar.checks)
      .filter((check) => check.essential)
      .map((check) => check.id),
  );
  return deferredItems
    .filter(
      (item): item is { checkId: string; reason: string } =>
        typeof item?.checkId === "string" &&
        typeof item?.reason === "string" &&
        essentialIds.has(item.checkId),
    )
    .map((item) => ({ checkId: item.checkId, reason: item.reason }));
}

export interface DoctorOptions {
  fixSafe?: boolean;
  refreshProfile?: boolean;
  generatedAt?: string;
  /**
   * npm `latest` lookup for the global-CLI check. Absent = not checked (the
   * default, so tests and library callers never touch the network); the
   * command passes the real fetcher unless CI or `updateCheck.enabled: false`.
   */
  fetchNpmLatest?: () => Promise<CliNpmLatest | null>;
  /** Test seams for the install checks (env, platform, home, fs readers). */
  installHealth?: Partial<
    Pick<
      InstallHealthGatherOptions,
      | "env"
      | "platform"
      | "homeDir"
      | "nodeExecPath"
      | "realpathImpl"
      | "readFileImpl"
      | "existsImpl"
    >
  >;
}

/** Global CLI on PATH under any of its binary names (`agent-kit`, then `missionkit`). */
async function resolveCliBin(
  env: EnvironmentReport,
  procEnv: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<{ binPath: string | null; binVersion: string | null }> {
  // The environment pillar already resolved `agent-kit` against the real PATH.
  if (procEnv === process.env && env.binPath) {
    return { binPath: env.binPath, binVersion: env.binVersion };
  }
  for (const pkg of CLI_NPM_PACKAGES) {
    const hit = await resolveBinOnPath(pkg.bin, procEnv, platform).catch(() => null);
    if (hit) {
      return { binPath: hit, binVersion: await readBinVersion(hit).catch(() => null) };
    }
  }
  return { binPath: null, binVersion: null };
}

async function runInstallHealth(
  rootDir: string,
  env: EnvironmentReport,
  options: DoctorOptions,
): Promise<InstallHealthReport> {
  const seams = options.installHealth ?? {};
  const procEnv = seams.env ?? process.env;
  const platform = seams.platform ?? process.platform;
  let latest: CliNpmLatest | null = null;
  const checked = options.fetchNpmLatest !== undefined;
  if (options.fetchNpmLatest) {
    latest = await options.fetchNpmLatest().catch(() => null);
  }
  const manifest = await loadAgentKitManifest(rootDir).catch(() => null);
  const bin = await resolveCliBin(env, procEnv, platform);
  return assessInstallHealth({
    cwd: rootDir,
    cliVersion: KIT_VERSION,
    npm: { checked, latest },
    binPath: bin.binPath,
    binVersion: bin.binVersion,
    manifest: manifest
      ? {
          version: manifest.version,
          registryUrl: manifest.registry?.url ?? null,
          registryRef: manifest.registry?.ref ?? null,
        }
      : null,
    ...seams,
    env: procEnv,
    platform,
  });
}

export async function runDoctor(cwd: string, options: DoctorOptions = {}): Promise<DoctorResult> {
  const rootDir = path.resolve(cwd);
  const hooks = await assessHooksHealth(rootDir);
  const envFile = await assessEnvFile(rootDir);
  const workspaceParent = await detectWorkspaceParent(rootDir);
  if (workspaceParent) {
    // Not a project: report read-only. No snapshot, no --fix-safe / --refresh-profile
    // writes, so `.cursor/` is never created in the parent folder.
    const scan = await runScanner(rootDir);
    const report = createReadinessReport(scan, {
      generatorVersion: KIT_VERSION,
      generatedAt: options.generatedAt,
    });
    const env = await assessEnvironment();
    return {
      report,
      safeChanges: [],
      hooks,
      env,
      envFile,
      // Machine-level checks still run; nothing is written in a parent folder.
      install: await runInstallHealth(rootDir, env, options),
      deferredEssentials: [],
      workspaceParent,
    };
  }
  // Environment pillar is read-only diagnostics; --fix-safe never runs env
  // self-heal (that's the future setup-global command), it just reports.
  const env = await assessEnvironment();
  const install = await runInstallHealth(rootDir, env, options);
  await writeInstallHealthSnapshot(rootDir, install, options.generatedAt).catch(() => undefined);
  if (options.fixSafe) {
    const execution = await executeSafeReadinessFixes(rootDir, {
      generatorVersion: KIT_VERSION,
      generatedAt: options.generatedAt,
    });
    await writeReadinessSnapshot(rootDir, execution.after);
    return {
      report: execution.after,
      safeChanges: execution.changes,
      hooks,
      env,
      envFile,
      install,
      deferredEssentials: await readDeferredEssentials(rootDir, execution.after),
    };
  }

  if (options.refreshProfile) {
    const refresh = await refreshRepositoryProfile(rootDir, {
      generatorVersion: KIT_VERSION,
      generatedAt: options.generatedAt,
    });
    const scan = await runScanner(rootDir);
    const report = createReadinessReport(scan, {
      generatorVersion: KIT_VERSION,
      generatedAt: options.generatedAt,
    });
    await writeReadinessSnapshot(rootDir, report);
    return {
      report,
      safeChanges: [],
      hooks,
      env,
      envFile,
      install,
      profileRefreshed: refresh.changed,
      deferredEssentials: await readDeferredEssentials(rootDir, report),
    };
  }

  const scan = await runScanner(rootDir);
  const report = createReadinessReport(scan, {
    generatorVersion: KIT_VERSION,
    generatedAt: options.generatedAt,
  });
  await writeReadinessSnapshot(rootDir, report);
  return {
    report,
    safeChanges: [],
    hooks,
    env,
    envFile,
    install,
    deferredEssentials: await readDeferredEssentials(rootDir, report),
  };
}

const INSTALL_SEVERITY_LABEL = { ok: "ok", warning: "WARN", info: "info" } as const;

export function printInstallHealth(install: InstallHealthReport): void {
  console.log("install:");
  for (const item of install.checks) {
    console.log(`  - ${item.label}: ${INSTALL_SEVERITY_LABEL[item.severity]} (${item.detail})`);
    if (item.fix && item.severity !== "ok") {
      console.log(`    ${item.fixKind === "config-line" ? "add" : "fix"}: ${item.fix}`);
    }
  }
}

export function printEnvFile(envFile: EnvFileReport): void {
  if (envFile.status === "none") return;
  const label = { ok: "ok", error: "ERROR", info: "hint" }[envFile.severity];
  console.log(`env file: ${label} (${envFile.detail})`);
  if (envFile.fix && envFile.severity !== "ok") console.log(`  fix: ${envFile.fix}`);
}

export function printDoctorSummary(result: DoctorResult, rootDir: string): void {
  if (result.workspaceParent) {
    for (const line of workspaceParentAdvisoryLines(rootDir, result.workspaceParent, "doctor")) {
      console.log(line);
    }
    return;
  }
  const { summary, pendingActions } = result.report;
  const fixed = result.safeChanges.filter((change) => change.status === "applied").length;
  const nextAction = pendingActions[0];
  console.log("Repository readiness");
  console.log(
    `  ready: ${summary.ready}, choices: ${summary.needs_choice}, manual: ${summary.manual}, blocked: ${summary.blocked}`,
  );
  console.log(`  safe fixes applied: ${fixed}`);
  console.log(`  pending actions: ${pendingActions.length}`);
  if (result.profileRefreshed !== undefined) {
    console.log(
      `  profile refreshed: ${result.profileRefreshed ? "yes (facts changed)" : "no (already current)"}`,
    );
  }
  for (const item of result.deferredEssentials) {
    console.log(`  Deferred essential: ${item.checkId} — ${item.reason}`);
  }
  console.log(`hooks: ${result.hooks.status}`);
  if (result.hooks.reasons.length > 0) {
    for (const reason of result.hooks.reasons.slice(0, 5)) {
      console.log(`  - ${reason}`);
    }
  }
  if (result.hooks.advisories.length > 0) {
    console.log("hooks advisories (soft; install via cp, see git-hooks/README.md):");
    for (const tip of result.hooks.advisories.slice(0, 5)) {
      console.log(`  - ${tip}`);
    }
  }

  printEnvFile(result.envFile);

  console.log("environment:");
  const pathLabel = result.env.binOnPath
    ? `ok (v${result.env.binVersion ?? "unknown"} at ${result.env.binPath})`
    : "MISSING";
  console.log(`  - bin on PATH (agent-kit): ${pathLabel}`);
  console.log(
    `  - npm prefix writable: ${result.env.npmPrefixWritable ? "ok" : "BLOCKED"}${
      result.env.npmPrefix.prefix ? ` (${result.env.npmPrefix.prefix})` : ""
    }`,
  );
  if (!result.env.npmPrefixWritable && result.env.npmPrefix.reason) {
    console.log(`    - ${result.env.npmPrefix.reason}`);
  }
  console.log(
    `  - node version >= ${MIN_NODE_VERSION_LABEL}: ${result.env.nodeVersionOk ? "ok" : "TOO OLD"} (${result.env.nodeVersion})`,
  );
  console.log(
    `  - shell profile: ${result.env.shellProfile ?? "not detected (zsh/bash only)"}${
      result.env.shell ? ` (shell: ${result.env.shell})` : ""
    }`,
  );

  printInstallHealth(result.install);

  // Check for ALLOW_MAIN_PUSH environment variable
  if (process.env.ALLOW_MAIN_PUSH === "1") {
    console.log("⚠️  WARNING: ALLOW_MAIN_PUSH=1 is set in environment");
    console.log("   This disables main-push protection for agent Shell commands.");
    console.log("   Consider unsetting it: unset ALLOW_MAIN_PUSH");
  }

  console.log(
    nextAction
      ? `Next: ${nextAction.recommendation}`
      : "Next: repository readiness checks are complete",
  );
}

export const doctorCommand = defineCommand({
  meta: {
    name: "doctor",
    description: "Diagnose repository readiness; optional --fix-safe local repairs.",
  },
  args: {
    cwd: {
      type: "string",
      default: process.cwd(),
    },
    json: {
      type: "boolean",
      description: "Print deterministic machine-readable JSON without status messages",
      default: false,
    },
    "fix-safe": {
      type: "boolean",
      description: "Apply only local, reversible, merge-safe readiness fixes",
      default: false,
    },
    "refresh-profile": {
      type: "boolean",
      description:
        "Reconcile .cursor/agent-kit.config.json with current scanner facts: fresh values win on shared keys, unrecognized existing keys are preserved",
      default: false,
    },
  },
  async run({ args }) {
    if (!args.json) {
      // npm latest comes from the machine notice cache (one lookup a day); no
      // config.json stamp, so a consumer repo gains no new file.
      await warnIfRunningCliBehindNpm(args.cwd, {
        warn: (message) => logger.warn(message),
        stamp: false,
        fetchLatest: async () => (await cachedCliNpmLatest())?.version ?? null,
      });
    }
    const npmAllowed = npmLatestCheckAllowed(
      process.env,
      await loadContextConfig(path.resolve(args.cwd)).catch(() => null),
    );
    const run = () =>
      runDoctor(args.cwd, {
        fixSafe: args["fix-safe"],
        refreshProfile: args["refresh-profile"],
        fetchNpmLatest: npmAllowed ? () => fetchLatestCliNpmVersion() : undefined,
      });
    const result = args.json ? await run() : await withCliProgress("doctor", run);
    // Silent and fail-open; adds a row only when this folder holds a kit manifest.
    await feedInstallsRegistry(path.resolve(args.cwd));
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    printDoctorSummary(result, path.resolve(args.cwd));
  },
});
