import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type EnvFileStatus =
  /** No `.env` and no `.env.example`: nothing to report. */
  | "none"
  /** `.env` exists, is gitignored and untracked (or not a git repo with nothing to leak). */
  | "ok"
  /** `.env` is tracked by git: secrets are in history. */
  | "tracked"
  /** `.env` exists but is not covered by gitignore. */
  | "not-ignored"
  /** `.env` is absent while `.env.example` is present. */
  | "missing-with-example";

export interface EnvFileReport {
  status: EnvFileStatus;
  severity: "ok" | "error" | "info";
  detail: string;
  fix?: string;
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}

/** Exit code of a git command in `cwd`; null when git is unavailable or `cwd` is not a repo. */
async function gitExit(cwd: string, args: string[]): Promise<number | null> {
  try {
    await execFileAsync("git", args, { cwd });
    return 0;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code !== "number") return null; // ENOENT (no git)
    // 128 = not a repository / fatal; 1 = definitive "no" for ls-files/check-ignore.
    return code === 1 ? 1 : null;
  }
}

/**
 * Read-only `.env` hygiene check for `agent-kit doctor`.
 * tracked or not ignored → error; absent with `.env.example` → hint.
 */
export async function assessEnvFile(rootDir: string): Promise<EnvFileReport> {
  const hasEnv = await exists(path.join(rootDir, ".env"));
  const hasExample = await exists(path.join(rootDir, ".env.example"));
  if (!hasEnv) {
    if (hasExample) {
      return {
        status: "missing-with-example",
        severity: "info",
        detail: ".env is absent but .env.example is present",
        fix: "cp .env.example .env  # then fill in real values (keep .env gitignored)",
      };
    }
    return { status: "none", severity: "ok", detail: "no .env file" };
  }
  // `git ls-files --error-unmatch` exits 0 when tracked, 1 when not.
  if ((await gitExit(rootDir, ["ls-files", "--error-unmatch", "--", ".env"])) === 0) {
    return {
      status: "tracked",
      severity: "error",
      detail: ".env is tracked by git; its secrets are in the repository history",
      fix: "git rm --cached .env, add `.env` to .gitignore, and rotate every secret it held",
    };
  }
  // `git check-ignore -q` exits 0 when ignored, 1 when not.
  if ((await gitExit(rootDir, ["check-ignore", "-q", "--", ".env"])) === 1) {
    return {
      status: "not-ignored",
      severity: "error",
      detail: ".env exists but is not covered by .gitignore",
      fix: "add `.env` to .gitignore (and `!.env.example` if you keep an example)",
    };
  }
  return { status: "ok", severity: "ok", detail: ".env is gitignored and untracked" };
}
