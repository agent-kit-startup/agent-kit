import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { loadManagedHashLedger } from "../lifecycle/overlay.js";
import {
  CLAUDE_COMMANDS_DIR_REL,
  CURSOR_COMMANDS_DIR_REL,
  discoverInstalledCommands,
  generateClaudeCommandAdapters,
  MODEL_INVOCATION_DISABLED,
  parseCommandFrontmatter,
  renderClaudeCommandAdapter,
  unquoteYamlScalar,
  yamlScalar,
} from "./claude-command-adapters.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const factoryClaudeCommandsDir = path.join(REPO_ROOT, CLAUDE_COMMANDS_DIR_REL);
/** Factory dogfood adapters are private-only; public-sync does not allowlist them. */
const factoryAdaptersPresent = existsSync(factoryClaudeCommandsDir);

async function seedCursorCommand(root: string, name: string, description: string): Promise<void> {
  const dir = path.join(root, CURSOR_COMMANDS_DIR_REL);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, `${name}.md`),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# Command: /${name}\n\nBody.\n`,
    "utf8",
  );
}

describe("parseCommandFrontmatter", () => {
  it("extracts the description field", () => {
    const raw = "---\nname: foo\ndescription: Does the thing.\n---\n\nBody\n";
    expect(parseCommandFrontmatter("foo", raw)).toEqual({
      name: "foo",
      description: "Does the thing.",
    });
  });

  it("returns null when there is no frontmatter fence or no description", () => {
    expect(parseCommandFrontmatter("foo", "# no frontmatter\n")).toBeNull();
    expect(parseCommandFrontmatter("foo", "---\nname: foo\n---\nbody\n")).toBeNull();
  });

  it("unquotes a double- or single-quoted description", () => {
    const double = '---\nname: foo\ndescription: "Cancel a plan: keep the \\"file\\"."\n---\n';
    expect(parseCommandFrontmatter("foo", double)?.description).toBe(
      'Cancel a plan: keep the "file".',
    );
    const single = "---\nname: foo\ndescription: 'It''s a plan: done.'\n---\n";
    expect(parseCommandFrontmatter("foo", single)?.description).toBe("It's a plan: done.");
    expect(unquoteYamlScalar('"')).toBe('"');
  });

  it("reads every shipped .cursor/commands description exactly as a strict YAML parser does", async () => {
    const dir = path.join(REPO_ROOT, CURSOR_COMMANDS_DIR_REL);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const raw = await readFile(path.join(dir, file), "utf8");
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
      const strict = (parseYaml(fm) as { description?: string } | null)?.description;
      expect(parseCommandFrontmatter(file.slice(0, -3), raw)?.description, file).toBe(strict);
    }
  });
});

describe("yamlScalar", () => {
  it("keeps a safe description plain so existing adapters stay byte-identical", () => {
    expect(yamlScalar("Run the active plan until it is done or blocked.")).toBe(
      "Run the active plan until it is done or blocked.",
    );
    expect(yamlScalar("Uses a URL like https://x.io/a#b and a.b:c.")).toBe(
      "Uses a URL like https://x.io/a#b and a.b:c.",
    );
  });

  it("quotes anything a strict parser would misread, and round-trips through one", () => {
    const nasty = [
      "Archive a parked plan: drop it.",
      "Trailing colon:",
      "Has a # comment marker",
      "[bracketed] start",
      "* star start",
      "@at start",
      "- dash start",
      "`backtick` start",
      "'single' start",
      '"double" start',
      "true",
      "No",
      "null",
      "~",
      "1.5",
      ".inf",
      " leading space",
      'Back\\slash and "quotes": both',
    ];
    for (const value of nasty) {
      const line = `description: ${yamlScalar(value)}`;
      expect(line, value).not.toBe(`description: ${value}`);
      expect((parseYaml(line) as { description: unknown }).description, value).toBe(value);
      const raw = `---\n${line}\n---\n`;
      // The kit reader trims, so only surrounding whitespace may differ.
      expect(parseCommandFrontmatter("x", raw)?.description, value).toBe(value.trim());
    }
  });
});

describe("renderClaudeCommandAdapter", () => {
  it("emits a description with `: ` as a quoted scalar that a strict parser accepts", () => {
    const description = "Archive a parked plan: drop it from the HANDOFF parked list.";
    const out = renderClaudeCommandAdapter({ name: "archive-plan", description });
    expect(out).toContain(`description: "${description}"`);
    const fm = /^---\n([\s\S]*?)\n---/.exec(out)?.[1] ?? "";
    expect(parseYaml(fm)).toEqual({ description, "disable-model-invocation": true });
  });

  it("is a thin pointer: frontmatter description + read-the-SoT body, no copied content", () => {
    const out = renderClaudeCommandAdapter({ name: "foo", description: "Does the thing." });
    expect(out).toContain("description: Does the thing.");
    expect(out).toContain("Read `.cursor/commands/foo.md` now and follow that contract exactly");
    expect(out).toContain("this file is only a thin adapter for Claude Code");
    expect(out).not.toContain("Body.");
  });

  it("tells the numbered-list fallback to emit the HITL_GATE sentinel and to cite HITL_REPLY", () => {
    const out = renderClaudeCommandAdapter({ name: "foo", description: "Does the thing." });
    expect(out).toContain("`HITL_GATE: <ask-id> | <label 1> | <label 2> | ...`");
    expect(out).toContain("immediately followed by the same labels as one numbered list");
    expect(out).toContain("`HITL_REPLY: <ask-id> | operator reply <n> | <label>`");
    expect(out).toContain(".cursor/skills/core/hitl-gates/SKILL.md");
  });

  it("renders disable-model-invocation only for promote/destructive/multi-plan commands", () => {
    expect([...MODEL_INVOCATION_DISABLED].sort()).toEqual([
      "archive-plan",
      "backlog-cancel",
      "backlog-delete",
      "cancel-plan",
      "git-prod",
      "hotfix",
      "kit-prod",
      "run-plan-all",
    ]);
    // The headless tick runs /git-staging itself, so staging adapters stay model-invocable.
    for (const name of ["git-staging", "kit-staging"]) {
      expect(renderClaudeCommandAdapter({ name, description: "Stage." })).not.toContain(
        "disable-model-invocation",
      );
    }
    const gated = renderClaudeCommandAdapter({ name: "git-prod", description: "Promote." });
    expect(gated).toMatch(/^---\ndescription: Promote\.\ndisable-model-invocation: true\n---\n/);
    const open = renderClaudeCommandAdapter({ name: "run-plan", description: "Run." });
    expect(open).toMatch(/^---\ndescription: Run\.\n---\n/);
    expect(open).not.toContain("disable-model-invocation");
  });

  it.skipIf(!factoryAdaptersPresent)(
    "matches every factory dogfood .claude/commands/*.md byte-for-byte",
    async () => {
      const commands = await discoverInstalledCommands(REPO_ROOT);
      expect(commands.length).toBeGreaterThan(0);
      for (const command of commands) {
        const actual = await readFile(
          path.join(factoryClaudeCommandsDir, `${command.name}.md`),
          "utf8",
        );
        expect(actual).toBe(renderClaudeCommandAdapter(command));
      }
    },
  );
});

describe("discoverInstalledCommands", () => {
  it("returns [] when .cursor/commands does not exist (not installed)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-none-"));
    expect(await discoverInstalledCommands(root)).toEqual([]);
  });

  it("excludes the reserved agent-kit name and skips unparseable sources", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-reserved-"));
    await seedCursorCommand(root, "foo", "Foo command.");
    await seedCursorCommand(root, "agent-kit", "Should never be picked up here.");
    const dir = path.join(root, CURSOR_COMMANDS_DIR_REL);
    await writeFile(path.join(dir, "broken.md"), "no frontmatter here\n", "utf8");

    const commands = await discoverInstalledCommands(root);
    expect(commands).toEqual([{ name: "foo", description: "Foo command." }]);
  });
});

describe("generateClaudeCommandAdapters", () => {
  it("writes an adapter for exactly the installed command set (none for uninstalled commands)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-gen-"));
    await seedCursorCommand(root, "foo", "Foo command.");
    await seedCursorCommand(root, "bar", "Bar command.");

    const results = await generateClaudeCommandAdapters(root);
    expect(results).toEqual(
      expect.arrayContaining([
        { relativePath: ".claude/commands/foo.md", status: "applied" },
        { relativePath: ".claude/commands/bar.md", status: "applied" },
      ]),
    );
    expect(results).toHaveLength(2);
    expect(existsSync(path.join(root, ".claude/commands/foo.md"))).toBe(true);
    expect(existsSync(path.join(root, ".claude/commands/baz.md"))).toBe(false);
  });

  it("is idempotent: a second run with no source changes reports unchanged, no rewrite churn", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-idempotent-"));
    await seedCursorCommand(root, "foo", "Foo command.");

    await generateClaudeCommandAdapters(root);
    const second = await generateClaudeCommandAdapters(root);
    expect(second).toEqual([{ relativePath: ".claude/commands/foo.md", status: "unchanged" }]);
  });

  it("refreshes a stale-but-unedited adapter when the source description changes", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-refresh-"));
    await seedCursorCommand(root, "foo", "Old description.");
    await generateClaudeCommandAdapters(root);

    await seedCursorCommand(root, "foo", "New description.");
    const results = await generateClaudeCommandAdapters(root);
    expect(results).toEqual([{ relativePath: ".claude/commands/foo.md", status: "refreshed" }]);
    const body = await readFile(path.join(root, ".claude/commands/foo.md"), "utf8");
    expect(body).toContain("description: New description.");
  });

  it("preserves a hand-edited adapter instead of clobbering it", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-preserve-"));
    await seedCursorCommand(root, "foo", "Old description.");
    await generateClaudeCommandAdapters(root);

    const customized =
      "---\ndescription: My own words.\n---\n\nCustom body, not the SoT pointer.\n";
    await writeFile(path.join(root, ".claude/commands/foo.md"), customized, "utf8");

    await seedCursorCommand(root, "foo", "New description.");
    const results = await generateClaudeCommandAdapters(root);
    expect(results).toEqual([
      { relativePath: ".claude/commands/foo.md", status: "preserved-customized" },
    ]);
    expect(await readFile(path.join(root, ".claude/commands/foo.md"), "utf8")).toBe(customized);
  });

  it("records generated adapters in the shared managed-hash ledger (overlay prefix)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-ledger-"));
    await seedCursorCommand(root, "foo", "Foo command.");
    await generateClaudeCommandAdapters(root);

    const ledger = await loadManagedHashLedger(root);
    expect(ledger.hashes[".claude/commands/foo.md"]).toBeDefined();
  });

  it("refuses a .claude/commands/x.md symlink outside the project; target unchanged, nothing else blocked", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-link-"));
    const outside = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-outside-"));
    const target = path.join(outside, "x.md");
    await writeFile(target, "outside\n", "utf8");
    await mkdir(path.join(root, ".claude/commands"), { recursive: true });
    await symlink(target, path.join(root, ".claude/commands/x.md"));
    await seedCursorCommand(root, "x", "X command.");
    await seedCursorCommand(root, "y", "Y command.");

    const results = await generateClaudeCommandAdapters(root);
    expect(results).toEqual([
      { relativePath: ".claude/commands/x.md", status: "skipped-symlink" },
      { relativePath: ".claude/commands/y.md", status: "applied" },
    ]);
    expect(await readFile(target, "utf8")).toBe("outside\n");
  });

  it("refuses when .claude/commands is a symlink to a directory outside the project", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-dirlink-"));
    const outside = await mkdtemp(path.join(tmpdir(), "ak-claude-cmds-dirout-"));
    await mkdir(path.join(root, ".claude"), { recursive: true });
    await symlink(outside, path.join(root, ".claude/commands"));
    await seedCursorCommand(root, "x", "X command.");

    const results = await generateClaudeCommandAdapters(root);
    expect(results).toEqual([{ relativePath: ".claude/commands/x.md", status: "skipped-symlink" }]);
    await expect(readFile(path.join(outside, "x.md"), "utf8")).rejects.toThrow();
  });
});
