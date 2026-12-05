/**
 * Git-workflow / protected-branch deny-list (CLI SoT; thin beforeShellExecution adapter).
 *
 * Scope is deliberately git-only (ADR `2026-07-29_cli-invariants-thin-hook-adapters`): the
 * guard protects human working-tree hunks and protected branches. It is NOT a general
 * destructive-command guard — `rm -rf /`, `chmod -R 777 /`, `dd …` return `allow`. Do not
 * describe it as one; widening the scope is a separate, deliberate plan.
 */

export type ShellPermission = "allow" | "deny";

export interface ShellGuardResult {
  permission: ShellPermission;
  /** Message for the agent when denied (cites canonical path). */
  agent_message?: string;
  /** Optional operator-visible note. */
  user_message?: string;
  /** Matched rule id when denied. */
  rule?: string;
}

export interface ShellGuardOptions {
  /** Current git branch (abbrev-ref). Used for bare / HEAD pushes. */
  currentBranch?: string | null;
  /**
   * Map of git remote name -> URL (e.g. from `git remote -v`). Used to resolve
   * `git push <remote-name> ...` to a URL for the public-repo-direct-write rule
   * when the public repo isn't named directly on the command line.
   */
  remotes?: Record<string, string> | null;
  /**
   * Base branch of each PR/MR a `gh pr merge` / `glab mr merge` segment names, keyed by
   * `prMergeKey`, resolved by the caller (`gh pr view` / `glab mr view`); `null` = could not
   * resolve. When absent, the base check of `pr-merge-protected-base` does not run (pure
   * callers); its API-merge and unresolved-merge checks still do.
   */
  prMergeBases?: Record<string, string | null> | null;
}

const CITE = "agent-kit guard shell (ADR 2026-07-29_cli-invariants-thin-hook-adapters)";

const PROTECTED_BRANCH_RE = /^(?:main|master|prod)$/;

/** Collapse whitespace / newlines so multiline shell payloads still match. */
export function normalizeShellCommand(command: string): string {
  return command.replace(/\s+/g, " ").trim();
}

/**
 * Join backslash-newline line continuations: an odd run of backslashes before the newline
 * (`\\\\` is an escaped backslash, not a continuation). No quote, heredoc or comment parsing.
 */
export function joinNonTerminatingNewlines(command: string): string {
  // The shell deletes the backslash-newline pair (no space), so `ma\\<NL>in` reads `main`.
  return command.replace(/(?<!\\)((?:\\\\)*)\\\r?\n/g, "$1");
}

const SEGMENT_SPLIT = /\r?\n|&&|\|\||[;|]|(?<![<>])&(?![<>])/;

function splitSegments(command: string): string[] {
  return command.split(SEGMENT_SPLIT).map(normalizeShellCommand).filter(Boolean);
}

/**
 * Fail-closed segment view: the union of segments with line continuations joined (catches
 * `git push origin \<NL>main`) and of the raw split on every newline (catches anything a
 * join could hide, such as `# note \<NL>git push origin main`). Rules deny when any segment
 * matches, so a join can only add denials, never remove one. Combinators (`&&`, `||`, `;`,
 * `|`, and a bare background `&` not adjacent to `<`/`>`) split in both views. Keeps leading
 * `ENV=val` on each segment.
 */
export function shellSegments(command: string): string[] {
  const joined = splitSegments(joinNonTerminatingNewlines(command));
  const raw = splitSegments(command);
  return [...new Set([...joined, ...raw])];
}

/**
 * Strip leading env assignments from a single segment so
 * `node … --command "git checkout -- x"` does not false-positive.
 */
export function stripLeadingEnvAssignments(segment: string): string {
  return segment.replace(/^(?:\w+=\S+\s+)*/, "");
}

/** Command wrappers that run their argument; value = flags that take a separate argument. */
const WRAPPER_ARG_FLAGS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["sudo", new Set(["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-U", "-T"])],
  ["env", new Set(["-u", "-C", "-S", "--unset", "--chdir", "--split-string"])],
  ["command", new Set<string>()],
  ["exec", new Set(["-a"])],
  ["nohup", new Set<string>()],
  ["time", new Set(["-f", "-o", "--format", "--output"])],
]);

/** git global options before the subcommand; value = takes a separate argument. */
const GIT_GLOBAL_OPTS: ReadonlyMap<string, boolean> = new Map([
  ["-C", true],
  ["-c", true],
  ["--git-dir", true],
  ["--work-tree", true],
  ["--namespace", true],
  ["--no-pager", false],
  ["-P", false],
  ["--literal-pathspecs", false],
]);

/** Shell reserved words that can precede a command in the same segment (`do git push …`). */
const SHELL_RESERVED_HEADS: ReadonlySet<string> = new Set([
  "do",
  "then",
  "else",
  "elif",
  "if",
  "while",
  "until",
  "!",
]);

/** Shells that run their `-c` script; a segment split already cut the script at `;`/`&&`/`|`. */
const SHELL_C_RE = /^(?:[\w./-]+\/)?(?:ba|z|da)?sh$/;
/** Shell options whose value is the next token (`-o pipefail`). */
const SHELL_ARG_FLAGS: ReadonlySet<string> = new Set(["-o", "+o", "-O", "+O"]);

/**
 * Index of the script token after `bash|sh|zsh|dash` flags, or -1 when no `-c` flag (alone or
 * bundled as `-lc`) is present: `bash script.sh` runs a file and stays its own head.
 */
function shellCScriptIndex(tokens: readonly string[]): number {
  let i = 1;
  let hasC = false;
  while (i < tokens.length && /^[-+]/.test(tokens[i] as string)) {
    const f = tokens[i] as string;
    if (SHELL_ARG_FLAGS.has(f)) {
      i += 2;
      continue;
    }
    if (/^-[a-zA-Z]+$/.test(f) && f.includes("c")) hasC = true;
    i++;
  }
  return hasC ? i : -1;
}

/**
 * Canonical invocation head for one segment: strips a leading `(` / `{`, env assignments,
 * shell reserved words (`do`, `then`, `else`, `elif`, `if`, `while`, `until`, `!`), a
 * `bash|sh|zsh|dash -c` wrapper and the opening quote of its script, the wrappers `sudo`,
 * `env`, `command`, `exec`, `nohup`, `time` (and their flags), and git global options
 * (`-C <p>`, `-c <k=v>`, `--git-dir`, `--work-tree`, `--no-pager`, `-P`, `--namespace`,
 * `--literal-pathspecs`), so `sudo git -C . push origin main` and
 * `do bash -c 'git push origin main'` read as `git push origin main`. A trailing `)`, `}` or
 * quote on the last token is dropped. `xargs` is not a wrapper: its head is denied by
 * `pr-merge-protected-base` instead (a missing selector would read as the current branch PR).
 */
export function canonicalGitHead(segment: string): string {
  let tokens = normalizeShellCommand(segment).split(" ").filter(Boolean);
  for (;;) {
    const t = tokens[0];
    if (t === undefined) break;
    if (/^[({]/.test(t)) {
      const rest = t.replace(/^[({]+/, "");
      tokens = rest ? [rest, ...tokens.slice(1)] : tokens.slice(1);
      continue;
    }
    if (/^\w+=/.test(t) || SHELL_RESERVED_HEADS.has(t)) {
      tokens = tokens.slice(1);
      continue;
    }
    if (SHELL_C_RE.test(t)) {
      const i = shellCScriptIndex(tokens);
      if (i < 0) break;
      const script = (tokens[i] ?? "").replace(/^\$?['"]/, "");
      tokens = script ? [script, ...tokens.slice(i + 1)] : tokens.slice(i + 1);
      continue;
    }
    const argFlags = WRAPPER_ARG_FLAGS.get(t);
    if (argFlags) {
      let i = 1;
      while (i < tokens.length && tokens[i]?.startsWith("-")) {
        i += argFlags.has(tokens[i] as string) ? 2 : 1;
      }
      tokens = tokens.slice(i);
      continue;
    }
    break;
  }
  // A group or a `-c` script can open in an earlier segment: `(cd x && git push origin main)`
  // ends in `main)`, `bash -c 'cd x; git push origin main'` in `main'`.
  if (tokens.length > 0) {
    const last = (tokens[tokens.length - 1] as string).replace(/[)}'"]+$/, "");
    tokens = last ? [...tokens.slice(0, -1), last] : tokens.slice(0, -1);
  }
  if (tokens.length > 0 && /^(?:[\w./-]+\/)?git$/.test(tokens[0] as string)) {
    let i = 1;
    while (i < tokens.length) {
      const t = tokens[i] as string;
      const name = t.includes("=") ? t.slice(0, t.indexOf("=")) : t;
      const takesArg = GIT_GLOBAL_OPTS.get(name);
      if (takesArg === undefined) break;
      i += takesArg && !t.includes("=") ? 2 : 1;
    }
    tokens = [tokens[0] as string, ...tokens.slice(i)];
  }
  return tokens.join(" ");
}

/**
 * Split into shell segments and canonicalize each head (env / wrappers / git global options)
 * so `node … --command "git checkout -- x"` does not false-positive.
 */
export function shellInvocationHeads(command: string): string[] {
  return shellSegments(command).map(canonicalGitHead).filter(Boolean);
}

/** True when ALLOW_MAIN_PUSH=1 is set inline on the segment or in process.env. */
function segmentHasAllowMainPushEnv(segment: string): boolean {
  if (process.env.ALLOW_MAIN_PUSH === "1") return true;
  const leading = segment.match(/^(?:\w+=\S+\s+)*/)?.[0] ?? "";
  return /(?:^|\s)ALLOW_MAIN_PUSH=1(?:\s|$)/.test(leading);
}

/** Flags that must never ride with an authorized /git-prod main push. */
function hasForbiddenMainPushFlags(head: string): boolean {
  for (const t of head.split(/\s+/).filter(Boolean)) {
    if (
      t === "--force" ||
      t === "-f" ||
      t === "--force-with-lease" ||
      t === "--no-verify" ||
      t === "--all" ||
      t === "--tags"
    ) {
      return true;
    }
  }
  return false;
}

/** The only flags an authorized /git-prod main push may carry. */
const AUTHORIZED_MAIN_PUSH_FLAGS: ReadonlySet<string> = new Set([
  "-u",
  "--set-upstream",
  "-v",
  "--verbose",
  "-q",
  "--quiet",
  "--progress",
  "--no-progress",
]);

/**
 * Documented /git-prod push shapes only: `git push <remote> main` or
 * `git push <remote> HEAD:main` (optional refs/heads/ on dest). No force
 * refspec, no master/prod, no forbidden flags.
 */
function isAuthorizedProdMainPush(head: string): boolean {
  if (!/^(?:[\w./-]+\/)?git\s+push\b/.test(head)) return false;
  if (hasForbiddenMainPushFlags(head)) return false;

  const after = head.replace(/^(?:[\w./-]+\/)?git\s+push\b/, "").trim();
  const positional: string[] = [];
  for (const t of after.split(/\s+/).filter(Boolean)) {
    if (t.startsWith("-")) {
      // Allowlist: any other flag (--mirror, -d, -fu, --force-if-includes, …) is unauthorized.
      if (!AUTHORIZED_MAIN_PUSH_FLAGS.has(t)) return false;
      continue;
    }
    positional.push(t);
  }
  // Documented forms are exactly <remote> <refspec>.
  const refspec = positional.length === 2 ? positional[1] : undefined;
  if (!refspec) return false;

  const unquoted = refspec.replace(/['"\\]/g, "");
  if (unquoted.startsWith("+")) return false;

  if (unquoted.includes(":")) {
    const src = unquoted.slice(0, unquoted.lastIndexOf(":"));
    if (src !== "HEAD") return false;
  }

  const dest = unquoted.includes(":") ? unquoted.slice(unquoted.lastIndexOf(":") + 1) : unquoted;
  return normalizePushRefspecToken(dest) === "main";
}

/**
 * True when this segment authorizes the documented /git-prod main push.
 * Requires ALLOW_MAIN_PUSH=1 (inline or process.env) *and* an authorized
 * shape; env alone must not bypass force / --no-verify / master / prod / --all|--tags.
 * Must see env before strip: `shellInvocationHeads` removes `ALLOW_MAIN_PUSH=1`.
 */
export function segmentAllowsMainPush(segment: string): boolean {
  if (!segmentHasAllowMainPushEnv(segment)) return false;
  return isAuthorizedProdMainPush(stripLeadingEnvAssignments(segment));
}

/**
 * Matches the public mirror repo slug in a `-R`/`--repo` value, a bare https/ssh
 * URL, or a git remote URL: `agent-kit-startup/agent-kit` (pre-transfer) or
 * `mission-kit/cli` (post-transfer, plan missionkit-rename r1) — never the
 * private `agent-kit-startup/agent-kit-dev` or `mission-kit/agent-kit-dev`
 * (negative lookahead excludes `-dev` and any other `[\w-]` continuation, so
 * `.git` / `#123` suffixes still match).
 */
const PUBLIC_REPO_RE = /(?:agent-kit-startup\/agent-kit|mission-kit\/cli)(?![\w-])/i;

/** True when ALLOW_PUBLIC_PUSH=1 is set inline on the segment or in process.env. */
function segmentHasAllowPublicPushEnv(segment: string): boolean {
  if (process.env.ALLOW_PUBLIC_PUSH === "1") return true;
  const leading = segment.match(/^(?:\w+=\S+\s+)*/)?.[0] ?? "";
  return /(?:^|\s)ALLOW_PUBLIC_PUSH=1(?:\s|$)/.test(leading);
}

/**
 * True when a `git push` head targets the public repo, either by an explicit
 * slug/URL on the command line or by a remote name resolved via `opts.remotes`
 * (from `git remote -v`). Generic remote names (e.g. a consumer's own `public`
 * remote) are never matched by name alone — only a resolved URL counts.
 */
function pushTargetsPublicRepo(head: string, remotes?: Record<string, string> | null): boolean {
  if (!/^(?:[\w./-]+\/)?git\s+push\b/.test(head)) return false;
  if (PUBLIC_REPO_RE.test(head)) return true;
  if (!remotes) return false;
  const after = head.replace(/^(?:[\w./-]+\/)?git\s+push\b/, "").trim();
  const remoteToken = after.split(/\s+/).find((t) => t && !t.startsWith("-"));
  if (!remoteToken) return false;
  const url = remotes[remoteToken];
  return typeof url === "string" && PUBLIC_REPO_RE.test(url);
}

/**
 * `gh pr create` / `gh pr merge` explicitly targeting the public repo
 * (`-R`/`--repo agent-kit-startup/agent-kit` or `mission-kit/cli`, or a bare
 * URL). Deliberately
 * narrow: `gh issue *` (public-issue-triage's documented flow) and `gh api`
 * are not covered here — see the ADR amendment for the named gaps.
 */
function ghTargetsPublicRepo(head: string): boolean {
  if (!/^(?:[\w./-]+\/)?gh\s+pr\s+(?:create|merge)\b/.test(head)) return false;
  return PUBLIC_REPO_RE.test(head);
}

/** A `gh pr merge` / `glab mr merge` invocation: which PR/MR, in which repo. */
export interface PrMergeTarget {
  forge: "github" | "gitlab";
  /** Number, URL or branch; null = the PR/MR of the current branch. */
  selector: string | null;
  /** `-R`/`--repo` value; null = the repo of the working directory. */
  repo: string | null;
}

const PR_MERGE_HEAD_RE = /^(?:[\w./-]+\/)?(gh\s+pr|glab\s+mr)\s+merge\b/;
/** Merge flags that take a value (gh and glab), so the value is not read as the selector. */
const PR_MERGE_VALUE_FLAGS: ReadonlySet<string> = new Set([
  "-R",
  "--repo",
  "-t",
  "--subject",
  "-b",
  "--body",
  "-F",
  "--body-file",
  "-A",
  "--author-email",
  "--match-head-commit",
  "-m",
  "--message",
  "--squash-message",
  "--sha",
]);

/**
 * Parse one canonical head as a PR/MR merge. Whitespace tokens only: a quoted
 * multi-word flag value before the selector misreads the selector, which then
 * fails to resolve and the rule denies (fail-closed).
 */
export function parsePrMergeHead(head: string): PrMergeTarget | null {
  const m = PR_MERGE_HEAD_RE.exec(head);
  if (!m?.[1]) return null;
  const forge = m[1].startsWith("gh") ? "github" : "gitlab";
  const tokens = head.slice(m[0].length).trim().split(/\s+/).filter(Boolean);
  let selector: string | null = null;
  let repo: string | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as string;
    const inline = /^(--?[\w-]+)=(.*)$/.exec(t);
    if (inline) {
      if (inline[1] === "-R" || inline[1] === "--repo") repo = inline[2] || null;
      continue;
    }
    if (t.startsWith("-")) {
      if (PR_MERGE_VALUE_FLAGS.has(t)) {
        if ((t === "-R" || t === "--repo") && tokens[i + 1]) repo = tokens[i + 1] as string;
        i++;
      }
      continue;
    }
    if (selector === null) selector = t;
  }
  return { forge, selector, repo };
}

/** A `gh api` / `glab api` invocation anywhere in the text, including inside `bash -c '…'`, a loop body or `xargs`. */
const FORGE_API_CALL_RE = /(?:^|[\s'"(;|&`$])(?:[\w./-]+\/)?(?:gh|glab)\s+api(?:\s|$)/;
/**
 * Forge API calls that merge: the REST PR merge endpoint (`pulls/<n>/merge`, any selector
 * form, `$n` and `{pull_number}` included), the branch merge endpoint (`repos/…/merges`),
 * GitLab's `merge_requests/<iid>/merge`, and the GraphQL merge / auto-merge / merge-queue
 * mutations. Matched on the whole command, so a quote or a split cannot hide the path.
 */
const FORGE_API_MERGE_RE =
  /\bpulls\/[^/\s'"]+\/merge\b|\/merges\b|\bmerge_requests\/[^/\s'"]+\/merge\b|\b(?:mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch|mergeRequestAccept|mergeRequestSetAutoMerge)\b/;

/**
 * True when the command calls a forge API merge (`gh api` / `glab api`), which
 * `parsePrMergeHead` cannot see: no base is resolved for it, so the rule denies it
 * whatever the base (fail-closed). `ALLOW_MAIN_PUSH=1` on the api segment, or in the
 * environment, lets it through like the main push. Not inspected: a GraphQL query read from
 * a file (`-F query=@q.graphql`, `--input`), which names no endpoint on the command line.
 */
export function forgeApiMergeCall(command: string): boolean {
  if (!FORGE_API_MERGE_RE.test(command)) return false;
  return shellSegments(command).some(
    (segment) => FORGE_API_CALL_RE.test(segment) && !segmentHasAllowMainPushEnv(segment),
  );
}

/**
 * A `gh pr merge` / `glab mr merge` invocation anywhere in a segment's text: at the head,
 * behind `do` / `then` / `else` / `!`, inside `bash -c '…'` / `sh -c '…'`, after `xargs`.
 */
const PR_MERGE_CALL_RE =
  /(?:^|[\s'"(;|&`$!{])(?:[\w./-]+\/)?(?:gh\s+pr|glab\s+mr)\s+merge(?![\w-])/;

/**
 * True when a segment runs a PR/MR merge the guard cannot resolve to a literal target:
 * the segment text names `gh pr merge` / `glab mr merge`, but its canonical head does not
 * parse as one (`xargs -n1 gh pr merge`, `echo gh pr merge`). A merge behind a reserved word
 * (`do`, `then`, `!`) or inside `bash -c` parses through `canonicalGitHead` and reaches the
 * base check instead, where a `$n` selector fails to resolve. No base can be resolved for such a
 * merge, so the rule denies it whatever the base, also for pure callers (fail-closed). Per
 * segment, so a literal merge elsewhere in the command does not hide one in a loop.
 * `ALLOW_MAIN_PUSH=1` on the segment, or in the environment, lets it through. Accepted
 * false positive: text that only mentions the invocation (`grep 'gh pr merge' f`). Out of
 * reach: a script file that runs the merge names none on the command line.
 */
export function unresolvedPrMergeCall(command: string): boolean {
  if (!PR_MERGE_CALL_RE.test(command)) return false;
  return shellSegments(command).some(
    (segment) =>
      PR_MERGE_CALL_RE.test(segment) &&
      !segmentHasAllowMainPushEnv(segment) &&
      literalPrMergeTarget(segment) === null,
  );
}

/** Shell expansion or quoting left in a selector/repo token: not the literal value gh sees. */
const SHELL_EXPANSION_RE = /[$`'"\\]/;

/**
 * The segment's merge target when both its selector and repo are literal: `gh pr merge $n`
 * (a loop variable), `"$PR"` or `$(…)` is null, so it is denied as unresolved without asking
 * the forge for a base.
 */
function literalPrMergeTarget(segment: string): PrMergeTarget | null {
  const target = parsePrMergeHead(canonicalGitHead(segment));
  if (!target) return null;
  if (SHELL_EXPANSION_RE.test(target.selector ?? "")) return null;
  if (SHELL_EXPANSION_RE.test(target.repo ?? "")) return null;
  return target;
}

export function prMergeKey(target: PrMergeTarget): string {
  return `${target.forge}\u0000${target.repo ?? ""}\u0000${target.selector ?? ""}`;
}

/** Every literal PR/MR merge the command runs, so the caller can resolve their bases. */
export function prMergeTargets(command: string): PrMergeTarget[] {
  return shellSegments(command)
    .map(literalPrMergeTarget)
    .filter((t): t is PrMergeTarget => t !== null);
}

function anyHeadMatches(command: string, re: RegExp): boolean {
  return shellInvocationHeads(command).some((head) => re.test(head));
}

function isProtectedBranch(name: string | null | undefined): boolean {
  return typeof name === "string" && PROTECTED_BRANCH_RE.test(name.trim());
}

/**
 * Delete all quote chars, backslashes, force `+`, and `refs/heads/` so protected-name
 * checks see bare branch names.
 * Closes surrounding (`'main'`, `"+main"`), prefixed (`+'main'`), embedded (`ma'in'`),
 * and shell-collapse backslash forms (`\main`, `ma\in`, `mai\n`).
 * Refnames containing quotes/backslashes are pathological; over-blocking risk is negligible.
 */
export function normalizePushRefspecToken(token: string): string {
  let t = token.trim();
  // Shell quote/backslash forms collapse to the same dest; strip before + / refs/heads/.
  t = t.replace(/['"\\]/g, "");
  if (t.startsWith("+")) t = t.slice(1);
  if (t.startsWith("refs/heads/")) t = t.slice("refs/heads/".length);
  if (t.startsWith("origin/")) t = t.slice("origin/".length);
  return t;
}

/** Protected push destination after refspec normalization (+ / refs/heads/). */
function pushHeadHasProtectedDest(head: string): boolean {
  if (/(?:HEAD|@):(?:refs\/heads\/)?(?:main|master|prod)\b/.test(head)) return true;
  if (/(?:^|\s)-(?:u|--set-upstream)\s+\S+\s+(?:main|master|prod)(?:\s|$)/.test(head)) {
    return true;
  }
  const after = head.replace(/^(?:[\w./-]+\/)?git\s+push\b/, "");
  for (const raw of after.split(/\s+/).filter(Boolean)) {
    if (raw.startsWith("-")) continue;
    const dest = raw.includes(":") ? raw.slice(raw.lastIndexOf(":") + 1) : raw;
    if (PROTECTED_BRANCH_RE.test(normalizePushRefspecToken(dest))) return true;
  }
  return false;
}

/** True when push has no explicit non-protected branch destination. */
function isBareOrHeadPushToCurrent(head: string): boolean {
  if (!/^(?:[\w./-]+\/)?git\s+push\b/.test(head)) return false;
  // Explicit protected destination already handled by git-push-main.
  if (pushHeadHasProtectedDest(head)) {
    return false;
  }
  // Explicit safe branch → allow
  if (
    /(?:^|\s)\+?(?:refs\/heads\/)?(?:origin\/)?(?:staging|develop|homologacao)(?:\s|$|:)/.test(
      head,
    ) ||
    /(?:HEAD|@):(?:refs\/heads\/)?(?!main|master|prod)[A-Za-z0-9._/-]+/.test(head)
  ) {
    return false;
  }
  const after = head.replace(/^(?:[\w./-]+\/)?git\s+push\b/, "").trim();
  const withoutFlags = after
    .replace(/(?:^|\s)(?:--force|-f|-u|--set-upstream|--tags|--all|--prune)(?=\s|$)/g, " ")
    .replace(/(?:^|\s)--\w[\w-]*(?:=\S+)?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!withoutFlags) return true; // bare git push / git push --force
  const tokens = withoutFlags.split(/\s+/);
  // remote only (origin) or remote + HEAD (`@` is git's alias for HEAD)
  if (tokens.length === 1) return true;
  if (tokens.length >= 2 && (tokens[1] === "HEAD" || tokens[1] === "@")) return true;
  if (/\bHEAD\b|(?:^|\s)@(?:\s|$)/.test(withoutFlags) && !/(?:HEAD|@):/.test(withoutFlags)) {
    return true;
  }
  return false;
}

/** Ordered deny rules: first match wins. Exported for vitest parity with hooks. */
export const SHELL_DENY_RULES: Array<{
  id: string;
  description: string;
  test: (command: string, opts?: ShellGuardOptions) => boolean;
  /** What to run instead; named in every denial (ADR amend 2026-11-26). */
  allowed: (command: string, opts?: ShellGuardOptions) => string;
}> = [
  {
    id: "git-checkout-path",
    description: "git checkout -- / HEAD -- / . discards working-tree edits",
    test: (cmd) =>
      shellInvocationHeads(cmd).some((head) => {
        if (!/^(?:[\w./-]+\/)?git\s+checkout\b/.test(head)) return false;
        // git checkout -- <paths> OR git checkout <ref> -- <paths>
        if (/\s--(?:\s|$)/.test(head)) return true;
        // git checkout .
        if (/\scheckout\s+\.(?:\s|$)/.test(head)) return true;
        // git checkout --theirs|--ours <paths> overwrites the worktree copy
        if (/\s--(?:theirs|ours)(?:\s|$)/.test(head)) return true;
        return false;
      }),
    allowed: () =>
      "`git switch <branch>` to change branches, `git stash` to set edits aside, `git restore --staged <path>` to unstage; resolve a conflict by editing the file",
  },
  {
    id: "git-restore",
    description: "git restore on the worktree discards working-tree edits",
    test: (cmd) =>
      shellInvocationHeads(cmd).some(
        (head) => /^(?:[\w./-]+\/)?git\s+restore\b/.test(head) && !restoreIsIndexOnly(head),
      ),
    allowed: () =>
      "`git restore --staged <path>` (index only, keeps the edit) or `git stash` to set edits aside",
  },
  {
    id: "git-reset-hard",
    description: "git reset --hard destroys uncommitted work",
    test: (cmd) => anyHeadMatches(cmd, /^(?:[\w./-]+\/)?git\s+reset\b.*--hard\b/),
    allowed: () =>
      "`git stash` to set edits aside, `git reset --keep <ref>` (refuses to drop local edits) or `git reset --soft <ref>`",
  },
  {
    id: "git-clean-fd",
    description: "git clean -fd removes untracked files",
    test: (cmd) =>
      shellInvocationHeads(cmd).some((head) => {
        if (!/^(?:[\w./-]+\/)?git\s+clean\b/.test(head)) return false;
        // Force and -d may ride in one bundle (-fd) or separate tokens (-f -d, --force -d).
        const tokens = head.split(/\s+/);
        const shortBundle = (t: string) => /^-[a-zA-Z]+$/.test(t);
        const hasForce = tokens.some((t) => t === "--force" || (shortBundle(t) && t.includes("f")));
        const hasD = tokens.some((t) => shortBundle(t) && t.includes("d"));
        return hasForce && hasD;
      }),
    allowed: () =>
      "`git clean -nd` to list what would go, then ask the operator before deleting untracked files",
  },
  {
    id: "public-repo-direct-write",
    description:
      "agents ship to the public repo only via scripts/sync-public.mjs (CI); no direct git push / gh pr create|merge against it",
    test: (cmd, opts) =>
      shellSegments(cmd).some((segment) => {
        if (segmentHasAllowPublicPushEnv(segment)) return false;
        const head = canonicalGitHead(segment);
        return pushTargetsPublicRepo(head, opts?.remotes) || ghTargetsPublicRepo(head);
      }),
    allowed: () =>
      "ship through /git-staging and /git-prod; the public repo is written by `scripts/sync-public.mjs` in CI",
  },
  {
    id: "git-push-main",
    description: "direct push to main/master/prod bypasses staging",
    test: (cmd, opts) =>
      shellSegments(cmd).some((segment) => {
        // Authorized /git-prod path (parity with git-hooks/pre-push).
        if (segmentAllowsMainPush(segment)) return false;
        const head = canonicalGitHead(segment);
        if (!/^(?:[\w./-]+\/)?git\s+push\b/.test(head)) return false;
        if (pushHeadHasProtectedDest(head)) {
          return true;
        }
        // Bare / HEAD push while checked out on a protected branch
        if (isProtectedBranch(opts?.currentBranch) && isBareOrHeadPushToCurrent(head)) {
          return true;
        }
        return false;
      }),
    allowed: () =>
      "push a working branch (`git push -u origin <branch>`) and open a PR into staging (/git-staging); main moves only through /git-prod",
  },
  {
    // Claude settings allow `gh pr merge` / `glab mr merge` so the /git-staging merge
    // skips the auto-mode classifier; this rule keeps that allowance to non-protected bases.
    // A forge API merge (`gh api … pulls/<n>/merge`, a GraphQL merge mutation) has no base
    // to resolve and no /git-staging use: it is denied outright, so neither the API nor
    // Colony's host path (typed yes for main) can be bypassed that way. A merge behind a head
    // the parser does not read (`xargs`) has no target either: denied outright too, so an
    // unrecognized head cannot skip the base check. Loop bodies, `then`, `!` and `bash -c`
    // are read by `canonicalGitHead` and go through the base check.
    id: "pr-merge-protected-base",
    description:
      "merging a PR/MR into main/master/prod bypasses /git-prod; an unresolved base (gh/glab could not read the PR/MR: not logged in, wrong selector, or no such PR) is denied too, and so is any gh api / glab api merge call (REST merge endpoint or GraphQL merge mutation) and any gh pr merge / glab mr merge the guard cannot resolve to a literal target (one run by xargs, or a loop over `$n`: run a literal `gh pr merge <n>` at the head of its own segment; text that only mentions the command is denied too)",
    test: (cmd, opts) => {
      if (forgeApiMergeCall(cmd)) return true;
      if (unresolvedPrMergeCall(cmd)) return true;
      const bases = opts?.prMergeBases;
      if (!bases) return false;
      return shellSegments(cmd).some((segment) => {
        // Same authorization as the /git-prod main push.
        if (segmentHasAllowMainPushEnv(segment)) return false;
        const target = literalPrMergeTarget(segment);
        if (!target) return false;
        const base = bases[prMergeKey(target)];
        return typeof base !== "string" || isProtectedBranch(base);
      });
    },
    allowed: prMergeAllowedHint,
  },
];

/**
 * `git restore` that only resets the index: `--staged` / `-S` without
 * `--worktree` / `-W` (short flags may be bundled, `-SW`).
 */
export function restoreIsIndexOnly(head: string): boolean {
  const tokens = head.split(/\s+/);
  const shortBundle = (t: string) => /^-[a-zA-Z]+$/.test(t);
  const staged = tokens.some((t) => t === "--staged" || (shortBundle(t) && t.includes("S")));
  const worktree = tokens.some((t) => t === "--worktree" || (shortBundle(t) && t.includes("W")));
  return staged && !worktree;
}

/**
 * The merge hint: a merge the guard could not resolve (no literal target, or
 * gh/glab could not read the PR/MR) names the `-R` form of its forge; a
 * resolved protected base names the staging route.
 */
function prMergeAllowedHint(command: string, opts?: ShellGuardOptions): string {
  const ghForm = "`gh pr merge <n> -R owner/repo`";
  const glabForm = "`glab mr merge <n> -R host/group/repo`";
  const staging = "merge only into staging (/git-staging); main moves through /git-prod";
  if (forgeApiMergeCall(command)) {
    return `a literal ${ghForm} or ${glabForm} at the head of its own segment; ${staging}`;
  }
  const bases = opts?.prMergeBases ?? {};
  const unresolved = shellSegments(command).filter((segment) => {
    if (!PR_MERGE_CALL_RE.test(segment)) return false;
    const target = literalPrMergeTarget(segment);
    return target === null || typeof bases[prMergeKey(target)] !== "string";
  });
  if (unresolved.length === 0) return staging;
  const forms = [
    unresolved.some((seg) => /\bgh\s+pr\s+merge\b/.test(seg)) ? ghForm : null,
    unresolved.some((seg) => /\bglab\s+mr\s+merge\b/.test(seg)) ? glabForm : null,
  ].filter((f): f is string => f !== null);
  const named = forms.length > 0 ? forms.join(" or ") : `${ghForm} or ${glabForm}`;
  return `name the PR/MR and its repo literally, at the head of its own segment, so the base resolves: ${named} (check \`gh auth status\` / \`glab auth status\`); ${staging}`;
}

export function evaluateShellCommand(
  command: string,
  opts: ShellGuardOptions = {},
): ShellGuardResult {
  const normalized = normalizeShellCommand(command);
  if (!normalized) {
    return { permission: "allow" };
  }
  for (const rule of SHELL_DENY_RULES) {
    // Raw command: rules split on newlines before normalizing each segment.
    if (rule.test(command, opts)) {
      const agent_message = `Denied by ${CITE}: ${rule.description} (rule \`${rule.id}\`). Instead: ${rule.allowed(command, opts)}. Never discard human hunks or push protected branches from the agent.`;
      return {
        permission: "deny",
        rule: rule.id,
        agent_message,
        user_message: agent_message,
      };
    }
  }
  return { permission: "allow" };
}
