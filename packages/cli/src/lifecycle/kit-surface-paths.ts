/**
 * Read-only answer to "where is the kit, and where are its commands and skills?" for host
 * adapters that read them in place (the pi extension, ADR
 * 2026-11-28_pi-harness-interactive-surface-extension, point 1). The adapter knows no kit
 * layout: when the kit moves out of `.cursor/` (7.0 neutral layout) only this answer changes.
 *
 * Stats only: no writes, no spawns, no network.
 */
import { stat } from "node:fs/promises";
import path from "node:path";
import { CURSOR_COMMANDS_DIR_REL } from "../generator/claude-command-adapters.js";
import { MANIFEST_RELATIVE_PATH } from "../manifest/types.js";
import { fileExists } from "../utils/fs.js";
import { SKILL_DIRS_REL } from "../utils/kit-paths.js";
import { KIT_VERSION } from "./version.js";

/** Bumped only when a field is removed or retyped; an added optional field keeps it. */
export const KIT_SURFACE_PATHS_SCHEMA_VERSION = 1;

export interface KitSurfacePaths {
  schemaVersion: number;
  /** Version of the CLI that answered. */
  kitVersion: string;
  /** Absolute kit root: the nearest directory with the kit manifest. */
  root: string;
  /** Absolute slash-command directory (`<name>.md` files), or null when it does not exist. */
  commands: string | null;
  /** Absolute skill directories (`<name>/SKILL.md` folders) that exist, in discovery order. */
  skills: string[];
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Walk up from `cwd` to the nearest directory that has the kit manifest. Stops at the first
 * directory with `.git` (file or directory) that has no manifest, so a repository nested inside
 * a kit checkout does not inherit the parent kit. Returns null when no kit root is found.
 */
export async function resolveKitRoot(cwd: string): Promise<string | null> {
  let dir = path.resolve(cwd);
  for (;;) {
    if (await fileExists(path.join(dir, MANIFEST_RELATIVE_PATH))) return dir;
    if (await fileExists(path.join(dir, ".git"))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Kit root plus its command and skill directories, or null outside a kit. */
export async function resolveKitSurfacePaths(cwd: string): Promise<KitSurfacePaths | null> {
  const root = await resolveKitRoot(cwd);
  if (!root) return null;
  const commandsDir = path.join(root, CURSOR_COMMANDS_DIR_REL);
  const skillDirs = SKILL_DIRS_REL.map((rel) => path.join(root, rel));
  const present = await Promise.all(skillDirs.map(isDirectory));
  return {
    schemaVersion: KIT_SURFACE_PATHS_SCHEMA_VERSION,
    kitVersion: KIT_VERSION,
    root,
    commands: (await isDirectory(commandsDir)) ? commandsDir : null,
    skills: skillDirs.filter((_, i) => present[i]),
  };
}

export function noKitRootMessage(cwd: string): string {
  return `No Agent Kit here: no ${MANIFEST_RELATIVE_PATH} in ${path.resolve(cwd)} or its parents (up to the git root). Run from inside a kit project or pass --cwd <path>.`;
}

export function renderKitSurfacePaths(paths: KitSurfacePaths): string {
  return [
    `root: ${paths.root}`,
    `commands: ${paths.commands ?? "(none)"}`,
    `skills: ${paths.skills.length > 0 ? paths.skills.join(", ") : "(none)"}`,
  ].join("\n");
}
