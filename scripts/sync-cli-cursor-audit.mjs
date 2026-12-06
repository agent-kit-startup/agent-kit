#!/usr/bin/env node
/**
 * Sync the Cursor-native audit inventory into packages/cli/cursor-audit/ for npm publish.
 * Source of truth stays repo-root docs/; the CLI copy is build/prepack output (gitignored),
 * read by `agent-kit cursor-awareness` when the project has no docs/ inventory of its own.
 */
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");

/** Files copied from docs/ into the CLI package (same basenames). */
export const CURSOR_AUDIT_FILES = ["cursor-native-audit.md", "cursor-3-features.md"];

/** Package-relative directory that holds the copies. */
export const CURSOR_AUDIT_PACKAGE_DIR = "cursor-audit";

export function syncCursorAudit(root = repoRoot) {
  const dest = join(root, "packages", "cli", CURSOR_AUDIT_PACKAGE_DIR);
  for (const name of CURSOR_AUDIT_FILES) {
    const src = join(root, "docs", name);
    if (!existsSync(src)) throw new Error(`sync-cli-cursor-audit: missing source ${src}`);
  }
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const name of CURSOR_AUDIT_FILES) copyFileSync(join(root, "docs", name), join(dest, name));
  return dest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const dest = syncCursorAudit();
    console.error(`Synced docs/{${CURSOR_AUDIT_FILES.join(",")}} -> ${dest}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
