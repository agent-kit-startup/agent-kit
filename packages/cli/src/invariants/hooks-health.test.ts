import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTERACTIVE_ALLOW_RULES } from "../generator/claude-permissions.js";
import {
  assessClaudeCommandAdapters,
  assessClaudeGuardProbe,
  assessClaudeMergeAllowGuard,
  assessFactoryCliDist,
  assessGitHooksInstallDrift,
  assessHooksHealth,
  assessSignatureGateHook,
} from "./hooks-health.js";

const ADAPTERS = [
  "session-start.sh",
  "pre-compact.sh",
  "guard-shell.sh",
  "after-edit-schema.sh",
  "secrets-prompt.sh",
] as const;

async function writeWiredHooks(
  root: string,
  opts?: { executable?: boolean; withAdapters?: boolean },
) {
  const agent = path.join(root, ".cursor", "hooks", "agent");
  await mkdir(agent, { recursive: true });
  await writeFile(
    path.join(root, ".cursor", "hooks.json"),
    JSON.stringify({
      version: 1,
      hooks: {
        sessionStart: [{ command: ".cursor/hooks/agent/session-start.sh" }],
        preCompact: [{ command: ".cursor/hooks/agent/pre-compact.sh" }],
        beforeShellExecution: [{ command: ".cursor/hooks/agent/guard-shell.sh" }],
        afterFileEdit: [{ command: ".cursor/hooks/agent/after-edit-schema.sh" }],
        beforeSubmitPrompt: [{ command: ".cursor/hooks/agent/secrets-prompt.sh" }],
      },
    }),
    "utf8",
  );
  await writeFile(path.join(agent, "resolve-agent-kit.sh"), "#!/bin/sh\n", "utf8");
  if (opts?.withAdapters !== false) {
    for (const name of ADAPTERS) {
      await writeFile(path.join(agent, name), "#!/bin/sh\n", "utf8");
    }
  }
  if (opts?.executable !== false) {
    await chmod(path.join(agent, "resolve-agent-kit.sh"), 0o755);
    if (opts?.withAdapters !== false) {
      for (const name of ADAPTERS) {
        await chmod(path.join(agent, name), 0o755);
      }
    }
  }
  const bin = path.join(root, "node_modules", ".bin");
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(bin, "agent-kit"), "#!/bin/sh\n", "utf8");
  await chmod(path.join(bin, "agent-kit"), 0o755);
}

describe("assessHooksHealth", () => {
  it("reports missing when hooks.json absent", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("missing");
    expect(report.advisories).toEqual([]);
  });

  it("reports active for full Node adapter wiring", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    await writeWiredHooks(root);
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("active");
    expect(report.reasons).toEqual([]);
    expect(report.advisories).toEqual([]);
  });

  it("degrades when adapters are missing on disk", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    await writeWiredHooks(root, { withAdapters: false });
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("degraded");
    expect(report.reasons.some((r) => r.includes("missing adapter"))).toBe(true);
  });

  it("degrades when adapters are not executable", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    await writeWiredHooks(root, { executable: false });
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("degraded");
    expect(report.reasons.some((r) => r.includes("not executable"))).toBe(true);
  });

  it("degrades when CLI does not resolve", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    const agent = path.join(root, ".cursor", "hooks", "agent");
    await mkdir(agent, { recursive: true });
    await writeFile(
      path.join(root, ".cursor", "hooks.json"),
      JSON.stringify({
        version: 1,
        hooks: {
          sessionStart: [{ command: ".cursor/hooks/agent/session-start.sh" }],
          preCompact: [{ command: ".cursor/hooks/agent/pre-compact.sh" }],
          beforeShellExecution: [{ command: ".cursor/hooks/agent/guard-shell.sh" }],
          afterFileEdit: [{ command: ".cursor/hooks/agent/after-edit-schema.sh" }],
          beforeSubmitPrompt: [{ command: ".cursor/hooks/agent/secrets-prompt.sh" }],
        },
      }),
      "utf8",
    );
    await writeFile(path.join(agent, "resolve-agent-kit.sh"), "#!/bin/sh\n", "utf8");
    await chmod(path.join(agent, "resolve-agent-kit.sh"), 0o755);
    for (const name of ADAPTERS) {
      await writeFile(path.join(agent, name), "#!/bin/sh\n", "utf8");
      await chmod(path.join(agent, name), 0o755);
    }
    // No local bin/dist; clear PATH so `which agent-kit` cannot hit the host CLI.
    const prevPath = process.env.PATH;
    process.env.PATH = "/nonexistent-ak-path";
    try {
      const report = await assessHooksHealth(root);
      expect(report.status).toBe("degraded");
      expect(report.reasons.some((r) => r.includes("CLI not resolvable"))).toBe(true);
    } finally {
      process.env.PATH = prevPath;
    }
  });

  it("degrades when stop is present", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    await writeWiredHooks(root);
    const hooksPath = path.join(root, ".cursor", "hooks.json");
    const parsed = JSON.parse(await readFile(hooksPath, "utf8"));
    parsed.hooks.stop = [{ command: "echo no" }];
    await writeFile(hooksPath, JSON.stringify(parsed), "utf8");
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("degraded");
    expect(report.reasons.some((r) => r.includes("stop"))).toBe(true);
  });

  it("keeps status active when only git-hooks install drift advisories", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-hooks-"));
    await writeWiredHooks(root);
    await mkdir(path.join(root, "git-hooks"), { recursive: true });
    await mkdir(path.join(root, ".git", "hooks"), { recursive: true });
    await writeFile(path.join(root, "git-hooks", "pre-push"), "#!/bin/sh\n# canonical\n", "utf8");
    await writeFile(path.join(root, ".git", "hooks", "pre-push"), "#!/bin/sh\n# stale\n", "utf8");
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("active");
    expect(report.reasons).toEqual([]);
    expect(
      report.advisories.some((a) => a.includes("git-hooks drift") && a.includes("pre-push")),
    ).toBe(true);
    expect(report.advisories.some((a) => a.includes("cp git-hooks/"))).toBe(true);
  });
});

describe("assessGitHooksInstallDrift", () => {
  it("returns empty when git-hooks folder absent", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-drift-"));
    expect(await assessGitHooksInstallDrift(root)).toEqual([]);
  });

  it("advises when installed hook is missing", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-drift-"));
    await mkdir(path.join(root, "git-hooks"), { recursive: true });
    await mkdir(path.join(root, ".git", "hooks"), { recursive: true });
    await writeFile(path.join(root, "git-hooks", "pre-commit"), "#!/bin/sh\n", "utf8");
    const tips = await assessGitHooksInstallDrift(root);
    expect(tips.some((t) => t.includes("pre-commit") && t.includes("missing"))).toBe(true);
  });

  it("advises when contents differ", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-drift-"));
    await mkdir(path.join(root, "git-hooks"), { recursive: true });
    await mkdir(path.join(root, ".git", "hooks"), { recursive: true });
    await writeFile(path.join(root, "git-hooks", "pre-push"), "A\n", "utf8");
    await writeFile(path.join(root, ".git", "hooks", "pre-push"), "B\n", "utf8");
    const tips = await assessGitHooksInstallDrift(root);
    expect(tips.some((t) => t.includes("differs") && t.includes("pre-push"))).toBe(true);
  });

  it("returns empty when installed matches canonical", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-drift-"));
    await mkdir(path.join(root, "git-hooks"), { recursive: true });
    await mkdir(path.join(root, ".git", "hooks"), { recursive: true });
    const body = "#!/bin/sh\nexit 0\n";
    for (const name of ["pre-commit", "pre-push", "prepare-commit-msg"] as const) {
      await writeFile(path.join(root, "git-hooks", name), body, "utf8");
      await writeFile(path.join(root, ".git", "hooks", name), body, "utf8");
    }
    expect(await assessGitHooksInstallDrift(root)).toEqual([]);
  });
});

describe("assessFactoryCliDist", () => {
  const SHA = "c".repeat(40);
  const git = (answer: string | null) => async () => answer;

  beforeEach(() => {
    vi.stubEnv("AGENT_KIT_HOOK_BIN", "");
    vi.stubEnv("PATH", "/usr/bin:/bin");
  });
  afterEach(() => vi.unstubAllEnvs());

  async function factory(stamp: string | null | undefined): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "ak-factory-dist-"));
    const cli = path.join(root, "packages", "cli");
    await mkdir(path.join(cli, "dist"), { recursive: true });
    await mkdir(path.join(cli, "src"), { recursive: true });
    await writeFile(path.join(cli, "dist", "index.js"), "// built\n", "utf8");
    await writeFile(
      path.join(cli, "package.json"),
      JSON.stringify({ name: "@dadado/agent-kit-cli" }),
      "utf8",
    );
    if (stamp !== undefined) {
      await writeFile(
        path.join(cli, "dist", "build-stamp.json"),
        JSON.stringify({ schemaVersion: 1, sourceCommit: stamp, sourceDirty: false, builtAt: "x" }),
        "utf8",
      );
    }
    return root;
  }

  it("flags a stale dist for session-start and the guard with the fix", async () => {
    const tips = await assessFactoryCliDist(await factory(SHA), { git: git("4\n") });
    expect(tips).toEqual([
      "Factory hooks (session-start and the PreToolUse guard) run a stale CLI: packages/cli/dist was built from cccccccc and packages/cli/src is 4 commits ahead; run `pnpm build` in packages/cli.",
    ]);
  });

  it("flags an unstamped dist", async () => {
    const tips = await assessFactoryCliDist(await factory(undefined), { git: git(null) });
    expect(tips).toHaveLength(1);
    expect(tips[0]).toMatch(/has no build stamp.*run `pnpm build` in packages\/cli\.$/);
  });

  it("is silent on a fresh dist and when git fails", async () => {
    expect(await assessFactoryCliDist(await factory(SHA), { git: git("0") })).toEqual([]);
    expect(await assessFactoryCliDist(await factory(SHA), { git: git(null) })).toEqual([]);
  });

  it("is silent when the resolver picks node_modules/.bin/agent-kit first", async () => {
    const root = await factory(undefined);
    const bin = path.join(root, "node_modules", ".bin");
    await mkdir(bin, { recursive: true });
    await writeFile(path.join(bin, "agent-kit"), "#!/bin/sh\n", "utf8");
    await chmod(path.join(bin, "agent-kit"), 0o755);
    expect(await assessFactoryCliDist(root, { git: git("4") })).toEqual([]);
  });

  it("is silent in a consumer (no packages/cli)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-consumer-"));
    expect(await assessFactoryCliDist(root, { git: git("4") })).toEqual([]);
  });
});

describe("assessClaudeGuardProbe", () => {
  const DENY = JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "blocked",
    },
  });

  beforeEach(() => {
    vi.stubEnv("AGENT_KIT_HOOK_BIN", "");
    vi.stubEnv("PATH", "/usr/bin:/bin");
  });
  afterEach(() => vi.unstubAllEnvs());

  async function setup(settings: unknown | null, cliStdout?: string) {
    const root = await mkdtemp(path.join(tmpdir(), "ak-guard-probe-"));
    if (settings !== null) {
      await mkdir(path.join(root, ".claude"), { recursive: true });
      await writeFile(
        path.join(root, ".claude", "settings.json"),
        JSON.stringify(settings),
        "utf8",
      );
    }
    if (cliStdout !== undefined) {
      const bin = path.join(root, "node_modules", ".bin");
      await mkdir(bin, { recursive: true });
      const script = path.join(bin, "agent-kit");
      await writeFile(script, `#!/bin/sh\nprintf '%s' '${cliStdout}'\n`, "utf8");
      await chmod(script, 0o755);
    }
    return root;
  }

  const withGuard = {
    hooks: {
      SessionStart: [{ hooks: [{ command: "x hook session-start --format claude" }] }],
      PreToolUse: [{ matcher: "Bash", hooks: [{ command: "x guard shell --format claude" }] }],
    },
  };

  it("is silent without .claude/settings.json", async () => {
    expect(await assessClaudeGuardProbe(await setup(null))).toEqual([]);
  });

  it("is silent when the guard hook is active and the CLI denies", async () => {
    expect(await assessClaudeGuardProbe(await setup(withGuard, DENY))).toEqual([]);
  });

  it("advises when the resolved CLI answers in the Cursor format (old CLI)", async () => {
    const root = await setup(withGuard, '{"permission":"deny","user_message":"blocked"}');
    const tips = await assessClaudeGuardProbe(root);
    expect(tips).toHaveLength(1);
    expect(tips[0]).toContain("too old or stale dist");
  });

  it("advises when the resolved CLI prints nothing", async () => {
    const tips = await assessClaudeGuardProbe(await setup(withGuard, ""));
    expect(tips[0]).toContain("too old or stale dist");
  });

  it("advises when the CLI cannot be resolved", async () => {
    const tips = await assessClaudeGuardProbe(await setup(withGuard));
    expect(tips[0]).toContain("too old or stale dist");
  });

  it("advises to run install --claude when only the SessionStart marker is present", async () => {
    const root = await setup({ hooks: { SessionStart: withGuard.hooks.SessionStart } });
    const tips = await assessClaudeGuardProbe(root);
    expect(tips).toHaveLength(1);
    expect(tips[0]).toContain("agent-kit install --claude");
  });

  it("is silent when settings carry no kit marker", async () => {
    expect(await assessClaudeGuardProbe(await setup({ permissions: {} }))).toEqual([]);
  });

  it("surfaces through assessHooksHealth advisories", async () => {
    const root = await setup(withGuard, '{"permission":"deny"}');
    const report = await assessHooksHealth(root);
    expect(report.advisories.some((a) => a.includes("too old or stale dist"))).toBe(true);
  });
});

describe("assessClaudeMergeAllowGuard", () => {
  const mergeRows = [...INTERACTIVE_ALLOW_RULES];
  const guardGroup = { matcher: "Bash", hooks: [{ command: "x guard shell --format claude" }] };

  async function setup(files: Record<string, unknown>) {
    const root = await mkdtemp(path.join(tmpdir(), "ak-merge-allow-guard-"));
    await mkdir(path.join(root, ".claude"), { recursive: true });
    for (const [name, body] of Object.entries(files)) {
      await writeFile(
        path.join(root, ".claude", name),
        typeof body === "string" ? body : JSON.stringify(body),
        "utf8",
      );
    }
    return root;
  }

  it("flags merge allow rows with no guard hook, naming the rows and the guard rule", async () => {
    const tips = await assessClaudeMergeAllowGuard(
      await setup({ "settings.json": { permissions: { allow: mergeRows } } }),
    );
    expect(tips).toHaveLength(1);
    expect(tips[0]).toContain(mergeRows[0]);
    expect(tips[0]).toContain("pr-merge-protected-base");
    expect(tips[0]).toContain("agent-kit guard shell");
  });

  it("is silent when the guard hook sits beside the rows", async () => {
    const root = await setup({
      "settings.json": { permissions: { allow: mergeRows }, hooks: { PreToolUse: [guardGroup] } },
    });
    expect(await assessClaudeMergeAllowGuard(root)).toEqual([]);
  });

  it("counts settings.local.json rows and hooks too", async () => {
    const localRows = await setup({
      "settings.json": { hooks: { SessionStart: [] } },
      "settings.local.json": { permissions: { allow: ["Bash(gh pr merge:*)"] } },
    });
    expect(await assessClaudeMergeAllowGuard(localRows)).toHaveLength(1);
    const localGuard = await setup({
      "settings.json": { permissions: { allow: mergeRows } },
      "settings.local.json": { hooks: { PreToolUse: [guardGroup] } },
    });
    expect(await assessClaudeMergeAllowGuard(localGuard)).toEqual([]);
  });

  it("is silent without merge allow rows, without settings, or on unparseable JSON", async () => {
    expect(
      await assessClaudeMergeAllowGuard(
        await setup({ "settings.json": { permissions: { allow: ["Bash(npm test)"] } } }),
      ),
    ).toEqual([]);
    expect(await assessClaudeMergeAllowGuard(await setup({}))).toEqual([]);
    expect(await assessClaudeMergeAllowGuard(await setup({ "settings.json": "{ nope" }))).toEqual(
      [],
    );
  });

  it("leads the assessHooksHealth advisories (doctor prints the first five)", async () => {
    const root = await setup({ "settings.json": { permissions: { allow: mergeRows } } });
    const report = await assessHooksHealth(root);
    expect(report.advisories[0]).toContain("pr-merge-protected-base");
  });
});

describe("assessSignatureGateHook", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "sig-gate-"));
  });

  async function kitMarker() {
    await mkdir(path.join(root, "autogit"), { recursive: true });
    await writeFile(path.join(root, "autogit", "gitupdate.md"), "# gitupdate\n", "utf8");
  }

  it("is silent without the kit marker", async () => {
    expect(await assessSignatureGateHook(root)).toEqual([]);
  });

  it("flags a missing hook file with the update remedy when git-hooks/ is absent", async () => {
    await kitMarker();
    const tips = await assessSignatureGateHook(root);
    expect(tips).toHaveLength(1);
    expect(tips[0]).toContain("git-hooks/prepare-commit-msg");
    expect(tips[0]).toContain("agent-kit update");
  });

  it("flags a missing hook file when git-hooks/ exists without it", async () => {
    await kitMarker();
    await mkdir(path.join(root, "git-hooks"), { recursive: true });
    await writeFile(path.join(root, "git-hooks", "pre-commit"), "#!/bin/sh\n", "utf8");
    expect(await assessSignatureGateHook(root)).toHaveLength(1);
  });

  it("is silent when the hook file is present", async () => {
    await kitMarker();
    await mkdir(path.join(root, "git-hooks"), { recursive: true });
    await writeFile(path.join(root, "git-hooks", "prepare-commit-msg"), "#!/bin/sh\n", "utf8");
    expect(await assessSignatureGateHook(root)).toEqual([]);
  });

  it("surfaces through assessHooksHealth advisories even with no hooks.json", async () => {
    await kitMarker();
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("missing");
    expect(report.advisories.some((a) => a.includes("prepare-commit-msg"))).toBe(true);
  });
});

describe("assessClaudeCommandAdapters", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "ak-claude-adapters-"));
  });

  async function writeSource(name: string) {
    await mkdir(path.join(root, ".cursor", "commands"), { recursive: true });
    await writeFile(
      path.join(root, ".cursor", "commands", `${name}.md`),
      `---\nname: ${name}\ndescription: ${name} command\n---\n`,
      "utf8",
    );
  }

  async function writeAdapter(name: string) {
    await mkdir(path.join(root, ".claude", "commands"), { recursive: true });
    await writeFile(path.join(root, ".claude", "commands", `${name}.md`), "x", "utf8");
  }

  it("is silent without .claude/", async () => {
    await writeSource("run-plan");
    expect(await assessClaudeCommandAdapters(root)).toEqual([]);
  });

  it("is silent when .claude/ exists but no kit commands are installed", async () => {
    await writeAdapter("agent-kit");
    expect(await assessClaudeCommandAdapters(root)).toEqual([]);
  });

  it("warns and names the adopt command when only agent-kit.md exists", async () => {
    await writeSource("run-plan");
    await writeSource("handoff");
    await writeAdapter("agent-kit");
    const [msg, ...rest] = await assessClaudeCommandAdapters(root);
    expect(rest).toEqual([]);
    expect(msg).toContain("2 of 2");
    expect(msg).toContain("/handoff");
    expect(msg).toContain("agent-kit update --claude");
  });

  it("warns for a partial set and truncates the name list", async () => {
    for (const n of ["a", "b", "c", "d", "e"]) await writeSource(n);
    await writeAdapter("a");
    const [msg] = await assessClaudeCommandAdapters(root);
    expect(msg).toContain("4 of 5");
    expect(msg).toContain("+1 more");
  });

  it("is silent when every installed command has an adapter", async () => {
    await writeSource("run-plan");
    await writeAdapter("run-plan");
    expect(await assessClaudeCommandAdapters(root)).toEqual([]);
  });

  it("surfaces through assessHooksHealth advisories even without hooks.json", async () => {
    await writeSource("run-plan");
    await mkdir(path.join(root, ".claude"), { recursive: true });
    const report = await assessHooksHealth(root);
    expect(report.status).toBe("missing");
    expect(report.advisories.some((a) => a.includes("agent-kit update --claude"))).toBe(true);
  });
});
