/**
 * `agent-kit pi install|remove`: opt-in install of the Agent Kit bridge for pi
 * (ADR 2026-11-28_pi-harness-interactive-surface-extension, point 4).
 *
 * The CLI npm package is itself a pi package (`pi` manifest key in package.json lists
 * `pi/agent-kit.ts`), so the install is pi's documented package flow:
 * `pi install npm:<this package>@<this version>`. pi keeps its own npm directory (outside the
 * node prefix), so a node upgrade that empties the global prefix does not break the bridge.
 *
 * Never called from install, update, doctor or a headless tick. User scope by default
 * (`~/.pi/agent/settings.json`, or `$PI_CODING_AGENT_DIR`); `--local` writes `.pi/settings.json`.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { defineCommand } from "citty";
import { KIT_PACKAGE_NAME, KIT_VERSION } from "../lifecycle/version.js";

export interface PiRunResult {
  /** null when the process could not start (`missing` tells why). */
  code: number | null;
  stdout: string;
  stderr: string;
  /** `pi` is not on PATH. */
  missing: boolean;
}

/** Runs `pi <args>` and returns its output (pi's own lines are echoed in the result). */
export type PiRunner = (args: string[]) => Promise<PiRunResult>;

export interface PiCommandOptions {
  local: boolean;
  /** Pass pi's `--approve` (trust project-local files for this one pi command). Operator-given only. */
  approve?: boolean;
  dryRun: boolean;
  cwd: string;
  env?: NodeJS.ProcessEnv;
  packageName?: string;
  version?: string;
  run?: PiRunner;
}

export interface PiCommandResult {
  exitCode: number;
  lines: string[];
}

export const defaultPiRunner: PiRunner = (args) =>
  new Promise((resolve) => {
    execFile(
      "pi",
      args,
      { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const err = error as NodeJS.ErrnoException | null;
        resolve({
          code: err ? (typeof err.code === "number" ? err.code : null) : 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          missing: err?.code === "ENOENT",
        });
      },
    );
  });

const PI_MISSING =
  "pi is not on PATH. Install pi (https://pi.dev) first; the Agent Kit bridge is a pi package.";

/** `npm:<name>@<version>`, the pinned pi package source for this CLI. */
export function piPackageSpec(name: string, version: string): string {
  return `npm:${name}@${version}`;
}

/**
 * Package sources listed by `pi list` under the "User packages:" or "Project packages:" heading.
 * Format (pi 1.6.1): a heading line, then each source indented two spaces and its installed path
 * indented four.
 */
export function parsePiList(stdout: string): { user: string[]; project: string[] } {
  const out = { user: [] as string[], project: [] as string[] };
  let section: "user" | "project" | null = null;
  for (const line of stdout.split("\n")) {
    if (/^User packages:/.test(line)) section = "user";
    else if (/^Project packages:/.test(line)) section = "project";
    else if (/^\S/.test(line)) section = null;
    else if (section && /^ {2}\S/.test(line)) out[section].push(line.trim());
  }
  return out;
}

/** Configured npm sources for `name` (any version or none), e.g. `npm:@scope/pkg@1.2.3`. */
export function sourcesForPackage(sources: string[], name: string): string[] {
  const prefix = `npm:${name}`;
  return sources.filter((s) => s === prefix || s.startsWith(`${prefix}@`));
}

/**
 * pi reads project settings only for a trusted project (pi 1.6.1): once `.pi/settings.json`
 * exists, `pi install --local` and `pi remove --local` refuse ("Project is not trusted") and
 * `pi list` hides project packages unless the command carries `--approve`, which trusts
 * project-local files for that one command and stores nothing. Trust is the operator's call, so
 * `--approve` is passed only when the operator gives it.
 */
function scopeFlags(local: boolean, approve: boolean): string[] {
  if (!local) return [];
  return approve ? ["--local", "--approve"] : ["--local"];
}

const NOT_TRUSTED = /project is not trusted/i;
const APPROVE_HINT =
  "Re-run with --approve to let pi change this project's package config for this one command (pi's saved trust stays untouched).";

/** pi's own output, line by line, for the result. */
function piOutput(run: PiRunResult): string[] {
  return `${run.stdout}\n${run.stderr}`
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "");
}

function settingsTarget(options: PiCommandOptions): string {
  if (options.local) return path.join(options.cwd, ".pi", "settings.json");
  const agentDir = options.env?.PI_CODING_AGENT_DIR || path.join(homedir(), ".pi", "agent");
  return path.join(agentDir, "settings.json");
}

function removeLine(name: string, local: boolean): string {
  const line = ["pi", "remove", ...scopeFlags(local, false), `npm:${name}`].join(" ");
  return local ? `${line} (add --approve while pi does not trust this project)` : line;
}

/**
 * Configured sources in the chosen scope, or `skipped` when they cannot be read without trust:
 * pi lists project packages only with `--approve`, so `--local` without it skips the check.
 */
async function configuredSources(
  run: PiRunner,
  local: boolean,
  approve: boolean,
): Promise<{ sources: string[] } | { skipped: true } | { error: PiCommandResult }> {
  if (local && !approve) return { skipped: true };
  const listed = await run(["list", ...(local ? ["--approve"] : [])]);
  if (listed.missing) return { error: { exitCode: 1, lines: [PI_MISSING] } };
  if (listed.code !== 0) {
    const detail = listed.stderr.trim() || listed.stdout.trim();
    return {
      error: { exitCode: 1, lines: [`\`pi list\` failed (exit ${listed.code}): ${detail}`] },
    };
  }
  const parsed = parsePiList(listed.stdout);
  return { sources: local ? parsed.project : parsed.user };
}

function resolved(options: PiCommandOptions) {
  return {
    name: options.packageName ?? KIT_PACKAGE_NAME,
    version: options.version ?? KIT_VERSION,
    run: options.run ?? defaultPiRunner,
    scope: options.local ? "project" : "user",
    approve: options.approve === true,
  };
}

const SKIPPED_CHECK =
  "Skipped the already-configured check: pi lists project packages only with --approve.";

function refused(run: PiRunResult, args: string[]): PiCommandResult {
  const lines = piOutput(run);
  if (lines.some((l) => NOT_TRUSTED.test(l)))
    return { exitCode: 1, lines: [...lines, APPROVE_HINT] };
  return { exitCode: 1, lines: [...lines, `\`pi ${args.join(" ")}\` failed (exit ${run.code}).`] };
}

/** Body of `agent-kit pi install`, with output returned so it is testable. */
export async function runPiInstall(options: PiCommandOptions): Promise<PiCommandResult> {
  const { name, version, run, scope, approve } = resolved(options);
  if (!name) return { exitCode: 1, lines: ["Cannot read this CLI's package name."] };
  const spec = piPackageSpec(name, version);
  const installArgs = ["install", ...scopeFlags(options.local, approve), spec];
  const target = settingsTarget(options);

  const found = await configuredSources(run, options.local, approve);
  if ("error" in found) return found.error;
  const lines: string[] = [];
  if ("skipped" in found) lines.push(SKIPPED_CHECK);
  const current = "sources" in found ? sourcesForPackage(found.sources, name) : [];
  if (current.includes(spec)) {
    return {
      exitCode: 0,
      lines: [
        `Already installed: ${spec} (${scope} scope, ${target}). Nothing to do.`,
        `Remove with: ${removeLine(name, options.local)}`,
      ],
    };
  }
  if (current.length > 0) lines.push(`Replacing ${current.join(", ")} with ${spec}.`);
  if (options.dryRun) {
    lines.push(`Dry run. Would run: pi ${installArgs.join(" ")}`);
    lines.push(`It would write ${target}.`);
    return { exitCode: 0, lines };
  }

  const installed = await run(installArgs);
  if (installed.missing) return { exitCode: 1, lines: [PI_MISSING] };
  if (installed.code !== 0) {
    const failure = refused(installed, installArgs);
    return { exitCode: 1, lines: [...lines, ...failure.lines] };
  }
  lines.push(...piOutput(installed));
  lines.push(`Installed the Agent Kit bridge for pi: ${spec} (${scope} scope, ${target}).`);
  lines.push(
    "pi now loads the kit's commands, skills and session context in any folder with a kit; run /reload in open pi sessions.",
  );
  const agentDir = options.env?.PI_CODING_AGENT_DIR || path.join(homedir(), ".pi", "agent");
  const standalone = path.join(agentDir, "extensions", "agent-kit.ts");
  if (existsSync(standalone)) {
    lines.push(
      `Note: ${standalone} also exists; pi would load two bridges. Remove that file to keep only the package.`,
    );
  }
  lines.push(`Remove with: ${removeLine(name, options.local)}`);
  return { exitCode: 0, lines };
}

/** Body of `agent-kit pi remove`. Idempotent: nothing configured is exit 0. */
export async function runPiRemove(options: PiCommandOptions): Promise<PiCommandResult> {
  const { name, run, scope, approve } = resolved(options);
  if (!name) return { exitCode: 1, lines: ["Cannot read this CLI's package name."] };
  const found = await configuredSources(run, options.local, approve);
  if ("error" in found) return found.error;
  const nothing = `Not installed in ${scope} scope: npm:${name}. Nothing to do.`;
  const lines: string[] = [];
  if ("skipped" in found) lines.push(SKIPPED_CHECK);
  else if (sourcesForPackage(found.sources, name).length === 0) {
    return { exitCode: 0, lines: [nothing] };
  }
  const args = ["remove", ...scopeFlags(options.local, approve), `npm:${name}`];
  if (options.dryRun) {
    return { exitCode: 0, lines: [...lines, `Dry run. Would run: pi ${args.join(" ")}`] };
  }
  const removed = await run(args);
  if (removed.missing) return { exitCode: 1, lines: [PI_MISSING] };
  const output = piOutput(removed);
  if (removed.code !== 0) {
    // Without the list check, pi itself reports an absent package.
    if (output.some((l) => /no matching package found/i.test(l))) {
      return { exitCode: 0, lines: [...lines, nothing] };
    }
    const failure = refused(removed, args);
    return { exitCode: 1, lines: [...lines, ...failure.lines] };
  }
  return {
    exitCode: 0,
    lines: [
      ...lines,
      ...output,
      `Removed npm:${name} (${scope} scope, ${settingsTarget(options)}).`,
    ],
  };
}

const sharedArgs = {
  local: {
    type: "boolean",
    default: false,
    description: "Use this project's .pi/settings.json instead of the user settings",
  },
  approve: {
    type: "boolean",
    default: false,
    description:
      "With --local: pass pi's --approve (trust this project's files for this one pi command)",
  },
  "dry-run": {
    type: "boolean",
    default: false,
    description: "Print the pi command without running it",
  },
} as const;

function report(result: PiCommandResult): void {
  const stream = result.exitCode === 0 ? process.stdout : process.stderr;
  for (const line of result.lines) stream.write(`${line}\n`);
  process.exitCode = result.exitCode;
}

export const piCommand = defineCommand({
  meta: {
    name: "pi",
    description:
      "Opt-in: install or remove the Agent Kit bridge for pi (a pi package from this CLI's npm package)",
  },
  subCommands: {
    install: defineCommand({
      meta: {
        name: "install",
        description:
          "Run `pi install npm:<this CLI>@<this version>` (user scope; --local for project)",
      },
      args: sharedArgs,
      async run({ args }) {
        report(
          await runPiInstall({
            local: args.local === true,
            approve: args.approve === true,
            dryRun: args["dry-run"] === true,
            cwd: process.cwd(),
            env: process.env,
          }),
        );
      },
    }),
    remove: defineCommand({
      meta: { name: "remove", description: "Run `pi remove npm:<this CLI>` for the chosen scope" },
      args: sharedArgs,
      async run({ args }) {
        report(
          await runPiRemove({
            local: args.local === true,
            approve: args.approve === true,
            dryRun: args["dry-run"] === true,
            cwd: process.cwd(),
            env: process.env,
          }),
        );
      },
    }),
  },
});
