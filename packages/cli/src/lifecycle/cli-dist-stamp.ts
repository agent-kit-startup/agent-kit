/**
 * Build stamp for the factory `packages/cli/dist`.
 *
 * The factory hooks resolve `<root>/packages/cli/dist/index.js` before the global
 * CLI (`.cursor/hooks/agent/resolve-agent-kit.sh`, same order as doctor), so a dist
 * built from older source runs old hook behavior and reads as a product bug.
 * `pnpm build` in `packages/cli` writes `dist/build-stamp.json` after tsup with the
 * newest commit under `packages/cli/src`; session-start and doctor compare it with
 * the checkout and name the gap in one line.
 *
 * Fail-open everywhere: no git (a tarball, a CI checkout without history) writes a
 * stamp with an unknown source and never fails the build; any read or git error
 * makes the check say nothing.
 */
import { execFile } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export const CLI_BUILD_STAMP_FILE = "build-stamp.json";
export const CLI_DIST_ENTRY_REL = path.join("packages", "cli", "dist", "index.js");
export const CLI_BUILD_STAMP_SCHEMA = 1;
/** Only the kit's own CLI package counts: a consumer monorepo's `packages/cli` stays silent. */
export const KIT_CLI_PACKAGE_NAME = "@dadado/agent-kit-cli";
/** Fix line shared by session-start and doctor. */
export const CLI_DIST_STALE_FIX = "run `pnpm build` in packages/cli";
const GIT_TIMEOUT_MS = 2_000;

export interface CliBuildStamp {
  schemaVersion: number;
  /** Newest commit touching `packages/cli/src` at build time; null when git was unavailable. */
  sourceCommit: string | null;
  /** True when `packages/cli/src` had uncommitted changes; null when unknown. */
  sourceDirty: boolean | null;
  builtAt: string;
}

/** Runs git in `cwd`; resolves stdout, or null on any failure. */
export type GitRunner = (cwd: string, args: string[]) => Promise<string | null>;

export const defaultGitRunner: GitRunner = (cwd, args) =>
  new Promise((resolve) => {
    try {
      execFile(
        "git",
        args,
        { cwd, encoding: "utf8", timeout: GIT_TIMEOUT_MS, windowsHide: true },
        (err, stdout) => resolve(err ? null : String(stdout)),
      );
    } catch {
      resolve(null);
    }
  });

const SHA_RE = /^[0-9a-f]{40,64}$/;

/** Stamp for the package at `cliDir` (`packages/cli`): two git calls at build time only. */
export async function computeCliBuildStamp(
  cliDir: string,
  deps: { git?: GitRunner; now?: () => Date } = {},
): Promise<CliBuildStamp> {
  const git = deps.git ?? defaultGitRunner;
  const now = deps.now ?? (() => new Date());
  const head = (await git(cliDir, ["log", "-1", "--format=%H", "--", "src"]))?.trim() ?? "";
  const sourceCommit = SHA_RE.test(head) ? head : null;
  let sourceDirty: boolean | null = null;
  if (sourceCommit) {
    const status = await git(cliDir, ["status", "--porcelain", "--", "src"]);
    sourceDirty = status === null ? null : status.trim().length > 0;
  }
  return {
    schemaVersion: CLI_BUILD_STAMP_SCHEMA,
    sourceCommit,
    sourceDirty,
    builtAt: now().toISOString(),
  };
}

/** Writes `<cliDir>/dist/build-stamp.json`. Never throws: a stamp failure is not a build failure. */
export async function writeCliBuildStamp(
  cliDir: string,
  deps: { git?: GitRunner; now?: () => Date } = {},
): Promise<CliBuildStamp | null> {
  try {
    const stamp = await computeCliBuildStamp(cliDir, deps);
    await writeFile(
      path.join(cliDir, "dist", CLI_BUILD_STAMP_FILE),
      `${JSON.stringify(stamp, null, 2)}\n`,
    );
    return stamp;
  } catch {
    return null;
  }
}

/** Parsed stamp, or null when absent or not a stamp. */
export async function readCliBuildStamp(distDir: string): Promise<CliBuildStamp | null> {
  try {
    const raw = JSON.parse(
      await readFile(path.join(distDir, CLI_BUILD_STAMP_FILE), "utf8"),
    ) as Partial<CliBuildStamp> | null;
    if (!raw || typeof raw !== "object") return null;
    const sourceCommit =
      typeof raw.sourceCommit === "string" && SHA_RE.test(raw.sourceCommit)
        ? raw.sourceCommit
        : null;
    return {
      schemaVersion: typeof raw.schemaVersion === "number" ? raw.schemaVersion : 0,
      sourceCommit,
      sourceDirty: typeof raw.sourceDirty === "boolean" ? raw.sourceDirty : null,
      builtAt: typeof raw.builtAt === "string" ? raw.builtAt : "",
    };
  } catch {
    return null;
  }
}

export type CliDistFreshness =
  | { state: "fresh" }
  | { state: "stale"; sourceCommit: string; ahead: number }
  | { state: "missing" }
  | { state: "unknown-source" };

/**
 * Compares `<root>/packages/cli/dist/build-stamp.json` with the checkout: one git
 * call (`rev-list --count <stamp>..HEAD -- src`). Null when `root` is not a factory
 * checkout (no `packages/cli/src` next to the dist) or on any error.
 */
export async function assessCliDistFreshness(
  root: string,
  deps: { git?: GitRunner } = {},
): Promise<CliDistFreshness | null> {
  try {
    const cliDir = path.join(path.resolve(root), "packages", "cli");
    const distDir = path.join(cliDir, "dist");
    if (!(await isFile(path.join(distDir, "index.js")))) return null;
    if (!(await isDir(path.join(cliDir, "src")))) return null;
    if (!(await isKitCliPackage(cliDir))) return null;
    const stamp = await readCliBuildStamp(distDir);
    if (!stamp) return { state: "missing" };
    if (!stamp.sourceCommit) return { state: "unknown-source" };
    const git = deps.git ?? defaultGitRunner;
    const out = await git(cliDir, [
      "rev-list",
      "--count",
      `${stamp.sourceCommit}..HEAD`,
      "--",
      "src",
    ]);
    const ahead = out === null ? Number.NaN : Number.parseInt(out.trim(), 10);
    if (!Number.isFinite(ahead) || ahead < 0) return null;
    return ahead === 0
      ? { state: "fresh" }
      : { state: "stale", sourceCommit: stamp.sourceCommit, ahead };
  } catch {
    return null;
  }
}

/** One-line description of a stale or unstamped dist, or null when fresh/unknown. */
export function describeCliDistFreshness(f: CliDistFreshness | null): string | null {
  if (!f || f.state === "fresh") return null;
  if (f.state === "stale") {
    const commits = f.ahead === 1 ? "1 commit" : `${f.ahead} commits`;
    return `packages/cli/dist was built from ${f.sourceCommit.slice(0, 8)} and packages/cli/src is ${commits} ahead`;
  }
  if (f.state === "missing") {
    return "packages/cli/dist has no build stamp (built before stamps existed or outside `pnpm build`), so its source age is unknown";
  }
  return "packages/cli/dist build stamp has no source commit (built without git history), so its source age is unknown";
}

/**
 * Root of the factory checkout whose `packages/cli/dist/index.js` is this running
 * script, or null (global CLI, node_modules bin, tsx from src).
 */
export function factoryRootFromScript(scriptPath: string | undefined): string | null {
  if (!scriptPath) return null;
  const abs = path.resolve(scriptPath);
  const suffix = path.sep + CLI_DIST_ENTRY_REL;
  return abs.endsWith(suffix) ? abs.slice(0, -suffix.length) || path.sep : null;
}

async function isKitCliPackage(cliDir: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await readFile(path.join(cliDir, "package.json"), "utf8")) as {
      name?: unknown;
    };
    return pkg.name === KIT_CLI_PACKAGE_NAME;
  } catch {
    return false;
  }
}

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}
