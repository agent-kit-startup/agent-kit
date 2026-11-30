/**
 * Claude Code command adapters: `.claude/commands/<name>.md` thin pointer
 * files, one per installed `.cursor/commands/<name>.md`, so Claude Code's
 * slash catalog mirrors whatever the consumer actually installed. Opt-in
 * (flag or pack) — see `applyPersonalization`'s `claudeAdapters` input
 * (wired to `install --claude`); this module has no gate of its own.
 *
 * Thin adapters, single SoT (ADR 2026-08-13_claude-cli-kit-load-bootstrap.md,
 * amended 2026-08-21): each generated file is frontmatter + a one-line
 * "read the SoT and follow it" body — no copied command prose. Never
 * generated for the reserved `agent-kit` name: that file is the kit-load
 * `/agent-kit` refresh command (write-once, `claude-kit-load.ts`), a
 * different artifact with no `.cursor/commands/agent-kit.md` counterpart.
 *
 * Overlay semantics: `.claude/commands/` is a `CONSUMER_OVERLAY_PREFIXES`
 * entry (`lifecycle/overlay.ts`). A missing target is written. An existing
 * target whose content already matches the freshly rendered body is left
 * alone. A target that differs is refreshed when it matches the last managed
 * hash (or a known shipped body, ledger-absent) and preserved as customized
 * otherwise — the consumer's hand edits are never silently clobbered.
 *
 * Known limitation (not implemented here, tracked as a follow-up in the ADR
 * amendment): a `.cursor/commands/<name>.md` that is later removed does not
 * cause this pass to delete the corresponding `.claude/commands/<name>.md`.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  contentHash,
  loadManagedHashLedger,
  saveManagedHashLedger,
  shouldPreserveCustomizedOverlay,
} from "../lifecycle/overlay.js";
import { isRealWriteTargetContained, resolveContained } from "../lifecycle/paths.js";
import { ensureDir, fileExists } from "../utils/fs.js";

export const CURSOR_COMMANDS_DIR_REL = ".cursor/commands";
export const CLAUDE_COMMANDS_DIR_REL = ".claude/commands";

/** The kit-load `/agent-kit` refresh command; never fought by generation. */
export const RESERVED_ADAPTER_NAMES = new Set(["agent-kit"]);

export interface SourceCommand {
  name: string;
  description: string;
}

export type ClaudeCommandAdapterStatus =
  | "applied"
  | "unchanged"
  | "refreshed"
  | "preserved-customized"
  | "skipped-symlink";

export interface ClaudeCommandAdapterResult {
  relativePath: string;
  status: ClaudeCommandAdapterStatus;
}

/**
 * Value of a single-line YAML scalar: a double-quoted value is unescaped (JSON escapes, the
 * subset the kit writes), a single-quoted one has `''` folded to `'`, a plain one is as-is.
 */
export function unquoteYamlScalar(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "string") return parsed;
    } catch {
      // Not JSON-compatible: fall back to dropping the quotes.
    }
    return value.slice(1, -1);
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

/**
 * True when `value` can be written as a plain YAML scalar and read back as the same string.
 * Conservative: anything a strict parser could read as another type or structure is quoted.
 */
export function isPlainYamlSafe(value: string): boolean {
  if (value === "" || value !== value.trim()) return false;
  if (/[\n\r\t]/.test(value)) return false;
  if (/: |:$| #/.test(value)) return false;
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(value)) return false;
  if (/^(?:~|null|true|false|yes|no|on|off|y|n)$/i.test(value)) return false;
  if (/^[-+]?(?:\.?\d|\.(?:inf|nan)$)/i.test(value)) return false;
  return true;
}

/** A `description:` frontmatter value: plain when safe, else double-quoted (JSON escapes). */
export function yamlScalar(value: string): string {
  return isPlainYamlSafe(value) ? value : JSON.stringify(value);
}

/** Minimal frontmatter reader for `---\nname: x\ndescription: y\n---` bodies. */
export function parseCommandFrontmatter(name: string, raw: string): SourceCommand | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!match) return null;
  const body = match[1] ?? "";
  const descMatch = /^description:\s*(.+)$/m.exec(body);
  if (!descMatch) return null;
  const description = unquoteYamlScalar((descMatch[1] ?? "").trim()).trim();
  if (!description) return null;
  return { name, description };
}

/** Numbered-list HITL fallback shared by every Claude Code adapter and the kit-load CLAUDE.md. */
export const CLAUDE_HITL_FALLBACK = `Cursor "Ask questions" is unavailable here: use AskUserQuestion when possible, else print one line \`HITL_GATE: <ask-id> | <label 1> | <label 2> | ...\` immediately followed by the same labels as one numbered list, one list per message, and WAIT for the answer (ask-id and labels: \`.cursor/skills/core/hitl-gates/SKILL.md\`). A headless reply arrives as \`HITL_REPLY: <ask-id> | operator reply <n> | <label>\`; cite that line as the Ask provenance.`;

/**
 * Production promote, destructive, and multi-plan commands: rendered with
 * `disable-model-invocation: true` so Claude Code never runs them on its own
 * through the Skill tool; the operator still types the slash to run one.
 * git-staging / kit-staging stay model-invocable: the headless tick contract
 * (plan-loop/run-loop.ts TICK_PROMPT) has the agent run /git-staging itself.
 */
export const MODEL_INVOCATION_DISABLED = new Set([
  "git-prod",
  "kit-prod",
  "backlog-delete",
  "backlog-cancel",
  "cancel-plan",
  "archive-plan",
  "hotfix",
  "run-plan-all",
]);

export function renderClaudeCommandAdapter(command: SourceCommand): string {
  const invocation = MODEL_INVOCATION_DISABLED.has(command.name)
    ? "disable-model-invocation: true\n"
    : "";
  return `---
description: ${yamlScalar(command.description)}
${invocation}---

Read \`.cursor/commands/${command.name}.md\` now and follow that contract exactly — it is the source of truth for /${command.name}; this file is only a thin adapter for Claude Code.

Adapter rules (Claude Code CLI):
- ${CLAUDE_HITL_FALLBACK}
- Skip or cancel means stop.
- Never \`/git-prod\` without an explicit operator yes.
- Do not clone Cursor hooks or invent behavior beyond the SoT file.
`;
}

/**
 * Discover installed `.cursor/commands/*.md` and their name + description.
 * An unreadable directory (not installed) yields an empty list, not a throw.
 * Sources missing a parseable `description:` are skipped rather than
 * generating a broken adapter.
 */
export async function discoverInstalledCommands(rootDir: string): Promise<SourceCommand[]> {
  const dir = path.join(rootDir, CURSOR_COMMANDS_DIR_REL);
  let entries: string[];
  try {
    entries = (await readdir(dir)).filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
  const commands: SourceCommand[] = [];
  for (const file of entries.sort()) {
    const name = file.slice(0, -3);
    if (RESERVED_ADAPTER_NAMES.has(name)) continue;
    try {
      const raw = await readFile(path.join(dir, file), "utf8");
      const parsed = parseCommandFrontmatter(name, raw);
      if (parsed) commands.push(parsed);
    } catch {
      // Unreadable source file: skip it, do not fail the whole pass.
    }
  }
  return commands;
}

/**
 * Generate/refresh `.claude/commands/<name>.md` pointer adapters for every
 * installed `.cursor/commands/*.md`. No adapter is written for a command the
 * consumer did not install. Caller decides whether to invoke this at all
 * (opt-in gate lives in `applyPersonalization` / `install`, not here).
 */
export async function generateClaudeCommandAdapters(
  rootDir: string,
): Promise<ClaudeCommandAdapterResult[]> {
  const commands = await discoverInstalledCommands(rootDir);
  if (commands.length === 0) return [];

  const ledger = await loadManagedHashLedger(rootDir);
  const results: ClaudeCommandAdapterResult[] = [];
  let ledgerDirty = false;

  for (const command of commands) {
    const relPath = path.posix.join(CLAUDE_COMMANDS_DIR_REL, `${command.name}.md`);
    const rendered = renderClaudeCommandAdapter(command);
    const abs = resolveContained(rootDir, relPath);

    // Never read or write through a symlinked adapter file or .claude/ dirs.
    if (!(await isRealWriteTargetContained(rootDir, abs))) {
      results.push({ relativePath: relPath, status: "skipped-symlink" });
      continue;
    }

    if (!(await fileExists(abs))) {
      await ensureDir(path.dirname(abs));
      await writeFile(abs, rendered, "utf8");
      ledger.hashes[relPath] = contentHash(rendered);
      ledgerDirty = true;
      results.push({ relativePath: relPath, status: "applied" });
      continue;
    }

    const localContent = await readFile(abs, "utf8");
    if (localContent === rendered) {
      if (ledger.hashes[relPath] !== contentHash(rendered)) {
        ledger.hashes[relPath] = contentHash(rendered);
        ledgerDirty = true;
      }
      results.push({ relativePath: relPath, status: "unchanged" });
      continue;
    }

    if (shouldPreserveCustomizedOverlay(localContent, ledger.hashes[relPath])) {
      results.push({ relativePath: relPath, status: "preserved-customized" });
      continue;
    }

    await writeFile(abs, rendered, "utf8");
    ledger.hashes[relPath] = contentHash(rendered);
    ledgerDirty = true;
    results.push({ relativePath: relPath, status: "refreshed" });
  }

  if (ledgerDirty) await saveManagedHashLedger(rootDir, ledger);
  return results;
}
