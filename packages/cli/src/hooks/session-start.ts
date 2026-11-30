import { type ChildProcess, spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { validateHandoffText } from "../invariants/handoff-schema.js";
import { stampLastCheckedAt } from "../lifecycle/check-updates.js";
import {
  assessCliDistFreshness,
  CLI_DIST_STALE_FIX,
  describeCliDistFreshness,
  factoryRootFromScript,
  type GitRunner,
} from "../lifecycle/cli-dist-stamp.js";
import { loadContextConfig } from "../lifecycle/context-config.js";
import {
  CHANGELOG_FETCH_TIMEOUT_MS,
  resolveInventoryRoot,
  stampCursorUpdateCheck,
} from "../lifecycle/cursor-update-awareness.js";
import {
  shouldEmitPublicInboundNudge,
  stampPublicInboundCheck,
} from "../lifecycle/public-inbound-radar.js";
import {
  computeUpdateNotice,
  UPDATE_NOTICE_SESSION_FETCH_TIMEOUT_MS,
  type UpdateNoticeOptions,
} from "../lifecycle/update-notice.js";
import { MANIFEST_RELATIVE_PATH } from "../manifest/types.js";
import { formatPlanIndexSection, writePlanIndex } from "../plan-index/plan-index.js";
import {
  collectLiveRoster,
  formatRosterLease,
  formatRosterRow,
  type LiveRoster,
} from "../plan-loop/live-roster.js";
import { READINESS_SNAPSHOT_RELATIVE_PATH } from "../scanner/snapshot.js";
import { fileExists } from "../utils/fs.js";
import { HANDOFF_REL } from "../utils/kit-paths.js";
import type { SessionStartHookFormat } from "./format-session-start.js";
import { capHandoffExcerpt, HANDOFF_EXCERPT_MAX_BYTES } from "./handoff-excerpt.js";
import {
  COLONY_HOST_HINT,
  CURSOR_AWARENESS_NUDGE,
  DOGFOOD_INBOX_HINT,
  HARD_RULES,
  PI_HOST_HITL,
  PUBLIC_INBOUND_NUDGE,
  UPDATE_CHECK_NUDGE,
} from "./hard-rules.js";

const NONE_PLACEHOLDERS = new Set(["none", "n/a", "empty", "nil"]);

/** Must exceed CHANGELOG_FETCH_TIMEOUT_MS so the child can finish before parent kill. */
export const CURSOR_AWARENESS_SPAWN_TIMEOUT_MS = CHANGELOG_FETCH_TIMEOUT_MS + 3_000;

export interface SessionStartPayload {
  workspace_roots?: string[];
}

async function readFull(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

function isMarkdownTableSeparator(line: string): boolean {
  const stripped = line.trim();
  if (!stripped.startsWith("|")) return false;
  const parts = stripped
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
  return parts.length > 0 && parts.every((cell) => /^:?-+:?$/.test(cell));
}

/** Match factory (`###`) and consumer (`##`) Unprocessed headings. */
export function parseUnprocessedDogfoodItems(readmeText: string): string[] {
  const items: string[] = [];
  let inSection = false;
  let sectionLevel = 0;
  const lines = readmeText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const unprocessedMatch = /^(#{2,3})\s+Unprocessed Files\b/.exec(line);
    if (unprocessedMatch) {
      const hashes = unprocessedMatch[1];
      if (!hashes) continue;
      inSection = true;
      sectionLevel = hashes.length;
      continue;
    }
    if (!inSection) continue;
    const headingMatch = /^(#{1,6})\s+/.exec(line);
    if (headingMatch) {
      // Any Processed heading ends the section (Files optional; mixed H2/H3 must not leak).
      if (/^#{1,6}\s+Processed(?:\s+Files)?\b/.test(line)) break;
      const hashes = headingMatch[1];
      if (hashes && hashes.length <= sectionLevel) break;
      continue;
    }
    // Header is the table row immediately before a separator, not a word allowlist.
    if (line.trim().startsWith("|") && isMarkdownTableSeparator(lines[i + 1] ?? "")) {
      continue;
    }
    const body = extractUnprocessedDogfoodLine(line);
    if (!body) continue;
    items.push(body);
  }
  return items;
}

/** Bullets, numbered lists, and markdown table rows (first cell). */
function extractUnprocessedDogfoodLine(line: string): string | null {
  const stripped = line.trim();
  if (!stripped) return null;

  let raw: string | null = null;
  if (stripped.startsWith("- ")) {
    raw = stripped.slice(2).trim();
  } else {
    const numbered = /^(\d+)[.)]\s+(.+)$/.exec(stripped);
    if (numbered?.[2]) {
      raw = numbered[2].trim();
    } else if (stripped.startsWith("|")) {
      if (isMarkdownTableSeparator(stripped)) return null;
      const parts = stripped
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim());
      if (parts.length === 0) return null;
      raw = (parts[0] ?? "").trim();
    }
  }

  if (!raw) return null;
  const normalized = raw.toLowerCase().replace(/[*_]/g, "").trim();
  if (!normalized || NONE_PLACEHOLDERS.has(normalized)) return null;
  return raw;
}

async function l0Present(root: string): Promise<boolean> {
  return (
    (await fileExists(path.join(root, MANIFEST_RELATIVE_PATH))) ||
    (await fileExists(path.join(root, ".cursor", "commands", "agent-kit-onboard.md"))) ||
    (await fileExists(path.join(root, ".cursor", "commands", "start-project.md")))
  );
}

function checkLabelAndRecommendation(check: Record<string, unknown>): [string, string] | null {
  const checkId = check.id;
  if (typeof checkId !== "string" || !checkId) return null;
  const actions = check.actions;
  if (Array.isArray(actions)) {
    for (const action of actions) {
      if (!action || typeof action !== "object") continue;
      const a = action as Record<string, unknown>;
      if (typeof a.id === "string" && typeof a.recommendation === "string") {
        return [a.id, a.recommendation];
      }
    }
  }
  const title = check.title;
  if (typeof title === "string" && title) return [checkId, title];
  return [checkId, "Resolve this readiness check"];
}

function unresolvedReadinessChecks(data: Record<string, unknown>): {
  essential: Record<string, unknown>[];
  nonessential: Record<string, unknown>[];
} {
  const essential: Record<string, unknown>[] = [];
  const nonessential: Record<string, unknown>[] = [];
  const pillars = data.pillars;
  if (!Array.isArray(pillars)) return { essential, nonessential };
  for (const pillar of pillars) {
    if (!pillar || typeof pillar !== "object") continue;
    const checks = (pillar as Record<string, unknown>).checks;
    if (!Array.isArray(checks)) continue;
    for (const check of checks) {
      if (!check || typeof check !== "object") continue;
      const c = check as Record<string, unknown>;
      if (c.status === "ready") continue;
      if (c.essential === true) essential.push(c);
      else nonessential.push(c);
    }
  }
  return { essential, nonessential };
}

async function readinessSection(root: string): Promise<string | null> {
  const snapshotPath = path.join(root, READINESS_SNAPSHOT_RELATIVE_PATH);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(await readFile(snapshotPath, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { essential, nonessential } = unresolvedReadinessChecks(data);
  if (essential[0]) {
    const labeled = checkLabelAndRecommendation(essential[0]);
    if (!labeled) return null;
    const [actionId, recommendation] = labeled;
    return `## Repository readiness\n\nUnresolved essential check: \`${actionId}\`. ${recommendation} Run \`/agent-kit-onboard\` before \`/start-project\`. An active plan or HANDOFF remains the current work and is not replaced.`;
  }
  if (nonessential[0]) {
    const labeled = checkLabelAndRecommendation(nonessential[0]);
    if (!labeled) return null;
    const [actionId, recommendation] = labeled;
    return `## Repository readiness\n\nOptional readiness item: \`${actionId}\`. ${recommendation} This does not block \`/start-project\` or active plan work. Resume later with \`/agent-kit-onboard\` if useful.`;
  }
  const actions = data.pendingActions;
  if (!Array.isArray(actions) || !actions[0] || typeof actions[0] !== "object") return null;
  const first = actions[0] as Record<string, unknown>;
  if (typeof first.id !== "string" || typeof first.recommendation !== "string") return null;
  return `## Repository readiness\n\nOptional readiness item: \`${first.id}\`. ${first.recommendation} This does not block \`/start-project\` or active plan work. Resume later with \`/agent-kit-onboard\` if useful.`;
}

async function dogfoodInboxSection(root: string): Promise<string | null> {
  const candidateReadmes = [
    path.join(root, "dogfood", "README.md"),
    path.join(root, ".cursor", "dogfood", "README.md"),
  ];
  for (const readme of candidateReadmes) {
    if (!(await fileExists(readme))) continue;
    try {
      const text = await readFile(readme, "utf8");
      if (parseUnprocessedDogfoodItems(text).length) return DOGFOOD_INBOX_HINT;
    } catch {
      // ignore and try next
    }
  }
  return null;
}

/** One line when the session runs inside Colony (it sets `COLONY_HOST_CLI`). */
export function colonyHostSection(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.COLONY_HOST_CLI?.trim() ? COLONY_HOST_HINT : null;
}

/** Ceiling for the machine update notice (cache read + at most one bounded npm lookup a day). */
export const UPDATE_NOTICE_SECTION_DEADLINE_MS = UPDATE_NOTICE_SESSION_FETCH_TIMEOUT_MS + 1_000;

/**
 * Machine update notice (ADR 2026-07-27 Amend 2026-11-26): one line when the CLI
 * is behind npm or a registered install is behind the CLI; null when current,
 * off (CI, env opt-out, `updateCheck.enabled: false`) or on any error. In-process
 * and deadline-capped; never applies anything.
 */
export async function updateNoticeSection(
  root: string,
  options: UpdateNoticeOptions & { deadlineMs?: number } = {},
): Promise<string | null> {
  const { deadlineMs, ...noticeOptions } = options;
  const summary = await withDeadline(
    computeUpdateNotice(root, {
      timeoutMs: UPDATE_NOTICE_SESSION_FETCH_TIMEOUT_MS,
      ...noticeOptions,
    }),
    deadlineMs ?? UPDATE_NOTICE_SECTION_DEADLINE_MS,
  );
  return summary?.line ?? null;
}

/**
 * Legacy per-repo nudge (manifest vs public tags, a `git ls-remote` child): still
 * only on an explicit `updateCheck.enabled: true`, although the check itself is
 * on by default. The default path is {@link updateNoticeSection}, in-process.
 */
async function loadUpdateCheckPrefs(root: string): Promise<Record<string, unknown> | null> {
  const data = await loadContextConfig(root);
  if (!data) return null;
  const uc = data.updateCheck;
  if (!uc || typeof uc !== "object" || (uc as Record<string, unknown>).enabled !== true) {
    return null;
  }
  return uc as Record<string, unknown>;
}

/** Registers a spawned child so a section deadline can kill it. */
export type SectionChildTracker = (child: ChildProcess) => void;

export interface SessionStartSpawnDeps {
  spawnFn?: CursorAwarenessSpawn;
  runFallback?: (
    root: string,
    track?: SectionChildTracker,
  ) => Promise<Record<string, unknown> | null>;
  track?: SectionChildTracker;
  /** Receives the child's parsed JSON (or null) once the section's check settles. */
  onResult?: (result: Record<string, unknown> | null) => void;
}

/**
 * What one spawn-backed section did, for the parent's post-run stamp. `spawned` is
 * false when prefs gated the section off; `timedOut` when the deadline cut it.
 */
export interface SectionAttempt {
  spawned: boolean;
  timedOut: boolean;
  result: Record<string, unknown> | null;
}

/** Per-section ceiling for the update / cursor-awareness / public-inbound spawns. */
export const SESSION_START_SECTION_DEADLINE_MS = 6_000;

/** Resolve `work`, or null once `ms` elapses (calling `onDeadline` first). Never rejects. */
export function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  onDeadline?: () => void,
): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try {
        onDeadline?.();
      } catch {
        // Cleanup is best-effort; the null result still stands.
      }
      resolve(null);
    }, ms);
    const settle = (value: T | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    work.then(settle, () => settle(null));
  });
}

/**
 * Run one spawn-backed section under a deadline that kills its children. Killing the
 * primary makes it close, which can start a fallback after the deadline; that late
 * child is released at once instead of holding the hook open.
 */
export function runSectionWithDeadline(
  section: (root: string, sectionDeps: SessionStartSpawnDeps) => Promise<string | null>,
  root: string,
  spawnFn: CursorAwarenessSpawn | undefined,
  deadlineMs: number,
  attempt?: SectionAttempt,
): Promise<string | null> {
  const children: ChildProcess[] = [];
  let expired = false;
  const track: SectionChildTracker = (child) => {
    if (attempt) attempt.spawned = true;
    if (expired) releaseChild(child);
    else children.push(child);
  };
  const onResult = (result: Record<string, unknown> | null) => {
    if (attempt && !expired) attempt.result = result;
  };
  return withDeadline(section(root, { spawnFn, track, onResult }), deadlineMs, () => {
    expired = true;
    if (attempt) attempt.timedOut = true;
    for (const child of children) releaseChild(child);
  });
}

/**
 * True when the parent should stamp lastCheckedAt for a section: a child ran and did
 * not skip on prefs (interval / disabled / not applicable). Deadline cuts, errors and
 * unparseable output count as attempts so a slow network does not retry every session.
 */
export function sectionAttemptNeedsStamp(attempt: SectionAttempt): boolean {
  if (!attempt.spawned) return false;
  if (attempt.timedOut || !attempt.result) return true;
  const status = attempt.result.status;
  if (typeof status !== "string") return true;
  return status === "skipped-offline" || !status.startsWith("skipped-");
}

function releaseChild(child: ChildProcess): void {
  try {
    child.kill();
  } catch {
    // already gone
  }
  try {
    child.unref();
  } catch {
    // already gone
  }
}

function runUpdateCheckJson(
  root: string,
  track?: SectionChildTracker,
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [process.argv[1] ?? "", "update", "--check", "--json", "--respect-prefs", "--cwd", root],
      { stdio: ["ignore", "pipe", "ignore"], timeout: 12_000 },
    );
    track?.(child);
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => resolve(null));
    child.on("close", () => {
      try {
        const parsed = JSON.parse(out.trim()) as Record<string, unknown>;
        resolve(parsed && typeof parsed === "object" ? parsed : null);
      } catch {
        resolve(null);
      }
    });
  });
}

/**
 * sessionStart update-check section. Primary spawn is `agent-kit`; on ENOENT /
 * empty failure, exactly one fallback via `process.execPath` + argv[1].
 */
export async function updateCheckSection(
  root: string,
  deps: SessionStartSpawnDeps = {},
): Promise<string | null> {
  if ((await loadUpdateCheckPrefs(root)) === null) return null;
  const spawnFn = deps.spawnFn ?? spawn;
  const runFallback = deps.runFallback ?? runUpdateCheckJson;
  // Prefer PATH agent-kit when available; fall back to re-invoking this binary.
  const result = await new Promise<Record<string, unknown> | null>((resolve) => {
    let settled = false;
    let fallbackStarted = false;
    const finish = (value: Record<string, unknown> | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const startFallback = () => {
      if (settled || fallbackStarted) return;
      fallbackStarted = true;
      void runFallback(root, deps.track).then(finish);
    };
    const child = spawnFn(
      "agent-kit",
      ["update", "--check", "--json", "--respect-prefs", "--cwd", root],
      { stdio: ["ignore", "pipe", "ignore"], timeout: 12_000, shell: false },
    );
    deps.track?.(child);
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => {
      startFallback();
    });
    child.on("close", (code) => {
      if (settled || fallbackStarted) return;
      if (code !== 0 && !out.trim()) {
        startFallback();
        return;
      }
      try {
        finish(JSON.parse(out.trim()) as Record<string, unknown>);
      } catch {
        startFallback();
      }
    });
  });
  deps.onResult?.(result);
  if (!result || result.status !== "update-available") return null;
  if (result.applyRecommended === true) return null;
  const installed = String(result.installedVersion ?? "?");
  const latest = String(result.latestVersion ?? "?");
  return UPDATE_CHECK_NUDGE.replace("{installed}", installed).replace("{latest}", latest);
}

async function loadCursorUpdateCheckPrefs(root: string): Promise<Record<string, unknown> | null> {
  const data = await loadContextConfig(root);
  if (!data) return null;
  const uc = data.cursorUpdateCheck;
  if (!uc || typeof uc !== "object" || (uc as Record<string, unknown>).enabled !== true) {
    return null;
  }
  return uc as Record<string, unknown>;
}

function runCursorAwarenessJson(
  root: string,
  track?: SectionChildTracker,
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        process.argv[1] ?? "",
        "cursor-awareness",
        "--check",
        "--json",
        "--respect-prefs",
        "--cwd",
        root,
      ],
      { stdio: ["ignore", "pipe", "ignore"], timeout: CURSOR_AWARENESS_SPAWN_TIMEOUT_MS },
    );
    track?.(child);
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => resolve(null));
    child.on("close", () => {
      try {
        const parsed = JSON.parse(out.trim()) as Record<string, unknown>;
        resolve(parsed && typeof parsed === "object" ? parsed : null);
      } catch {
        resolve(null);
      }
    });
  });
}

/** True when the check result warrants a sessionStart Cursor-update nudge. */
export function shouldEmitCursorAwarenessNudge(result: Record<string, unknown> | null): boolean {
  if (!result || result.status !== "gaps-found") return false;
  if (result.applyRecommended === true || result.fieldReportRecommended === true) return false;
  const gaps = Array.isArray(result.gaps) ? result.gaps : [];
  return gaps.some(
    (g) => g && typeof g === "object" && (g as { id?: string }).id === "changelog-ahead",
  );
}

export type CursorAwarenessSpawn = typeof spawn;

/**
 * sessionStart Cursor-awareness section. Primary spawn is `agent-kit`; on ENOENT /
 * empty failure, exactly one fallback via `process.execPath` + argv[1].
 * Inject `spawnFn` / `runFallback` in tests.
 */
export async function cursorAwarenessSection(
  root: string,
  deps: SessionStartSpawnDeps = {},
): Promise<string | null> {
  if ((await loadCursorUpdateCheckPrefs(root)) === null) return null;
  const spawnFn = deps.spawnFn ?? spawn;
  const runFallback = deps.runFallback ?? runCursorAwarenessJson;
  const result = await new Promise<Record<string, unknown> | null>((resolve) => {
    let settled = false;
    let fallbackStarted = false;
    const finish = (value: Record<string, unknown> | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const startFallback = () => {
      if (settled || fallbackStarted) return;
      fallbackStarted = true;
      void runFallback(root, deps.track).then(finish);
    };
    const child = spawnFn(
      "agent-kit",
      ["cursor-awareness", "--check", "--json", "--respect-prefs", "--cwd", root],
      {
        stdio: ["ignore", "pipe", "ignore"],
        timeout: CURSOR_AWARENESS_SPAWN_TIMEOUT_MS,
        shell: false,
      },
    );
    deps.track?.(child);
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => {
      startFallback();
    });
    child.on("close", (code) => {
      if (settled || fallbackStarted) return;
      if (code !== 0 && !out.trim()) {
        startFallback();
        return;
      }
      try {
        finish(JSON.parse(out.trim()) as Record<string, unknown>);
      } catch {
        startFallback();
      }
    });
  });
  deps.onResult?.(result);
  if (!shouldEmitCursorAwarenessNudge(result)) return null;
  return CURSOR_AWARENESS_NUDGE;
}

/** Must exceed a typical gh list round-trip; fail-open on timeout. */
export const PUBLIC_INBOUND_SPAWN_TIMEOUT_MS = 30_000;

async function loadPublicInboundCheckPrefs(root: string): Promise<Record<string, unknown> | null> {
  const data = await loadContextConfig(root);
  if (!data) return null;
  const uc = data.publicInboundCheck;
  if (!uc || typeof uc !== "object" || (uc as Record<string, unknown>).enabled !== true) {
    return null;
  }
  return uc as Record<string, unknown>;
}

function runPublicInboundJson(
  root: string,
  track?: SectionChildTracker,
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [process.argv[1] ?? "", "public-inbound-radar", "--json", "--respect-prefs", "--cwd", root],
      { stdio: ["ignore", "pipe", "ignore"], timeout: PUBLIC_INBOUND_SPAWN_TIMEOUT_MS },
    );
    track?.(child);
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => resolve(null));
    child.on("close", () => {
      try {
        const parsed = JSON.parse(out.trim()) as Record<string, unknown>;
        resolve(parsed && typeof parsed === "object" ? parsed : null);
      } catch {
        resolve(null);
      }
    });
  });
}

/**
 * sessionStart public-inbound section. Opt-in via publicInboundCheck.enabled.
 * Primary spawn is `agent-kit`; on ENOENT / empty failure, one fallback via execPath.
 */
export async function publicInboundSection(
  root: string,
  deps: SessionStartSpawnDeps = {},
): Promise<string | null> {
  if ((await loadPublicInboundCheckPrefs(root)) === null) return null;
  const spawnFn = deps.spawnFn ?? spawn;
  const runFallback = deps.runFallback ?? runPublicInboundJson;
  const result = await new Promise<Record<string, unknown> | null>((resolve) => {
    let settled = false;
    let fallbackStarted = false;
    const finish = (value: Record<string, unknown> | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const startFallback = () => {
      if (settled || fallbackStarted) return;
      fallbackStarted = true;
      void runFallback(root, deps.track).then(finish);
    };
    const child = spawnFn(
      "agent-kit",
      ["public-inbound-radar", "--json", "--respect-prefs", "--cwd", root],
      {
        stdio: ["ignore", "pipe", "ignore"],
        timeout: PUBLIC_INBOUND_SPAWN_TIMEOUT_MS,
        shell: false,
      },
    );
    deps.track?.(child);
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => {
      startFallback();
    });
    child.on("close", (code) => {
      if (settled || fallbackStarted) return;
      if (code !== 0 && !out.trim()) {
        startFallback();
        return;
      }
      try {
        finish(JSON.parse(out.trim()) as Record<string, unknown>);
      } catch {
        startFallback();
      }
    });
  });
  deps.onResult?.(result);
  if (!shouldEmitPublicInboundNudge(result)) {
    return null;
  }
  return PUBLIC_INBOUND_NUDGE;
}

/**
 * Detached audit-session visibility (plan phase3-visibility).
 *
 * Mirrors the launcher's host-scope listing semantics
 * (.cursor/scripts/plan-external-review.sh `list_audit_sessions host`): the whole
 * `agent-kit-audit-` namespace (any workspace token, legacy unscoped
 * `agent-kit-audit-<pid>` names included), detached sessions only — attached
 * sessions are operator work in progress and are never counted. Implemented
 * natively (one `tmux list-sessions` + one `screen -ls`, short timeout) instead of
 * spawning the launcher script. Fail-open: silence on zero sessions, missing
 * tools, or any error; sessionStart is never broken or blocked by this section.
 */
const AUDIT_SESSION_NS_PREFIX = "agent-kit-audit-";

/** Per-command ceiling for the tmux/screen listing shell-outs. */
export const AUDIT_SESSION_LIST_TIMEOUT_MS = 2_000;

export interface DetachedAuditSession {
  channel: "tmux" | "screen";
  name: string;
  /** Seconds since the session started; -1 when it cannot be determined. */
  ageSeconds: number;
}

export type AuditSessionCommandRunner = (cmd: string, args: string[]) => Promise<string | null>;

function runAuditSessionCommand(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "ignore"],
      timeout: AUDIT_SESSION_LIST_TIMEOUT_MS,
      shell: false,
    });
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    // Tool missing / spawn failure: fail-open (null).
    child.on("error", () => resolve(null));
    // `screen -ls` exits 1 while successfully listing, so never gate on the exit code.
    child.on("close", () => resolve(out));
  });
}

/** Parse `tmux list-sessions -F '#{session_name} #{session_attached} #{session_created}'`. */
export function parseTmuxDetachedAuditSessions(
  out: string,
  nowEpochSeconds: number,
): DetachedAuditSession[] {
  const sessions: DetachedAuditSession[] = [];
  for (const line of out.split(/\r?\n/)) {
    const m = /^(\S+)\s+(\d+)\s+(\d+)$/.exec(line.trim());
    if (!m) continue;
    const [, name, attached, created] = m;
    if (!name || !name.startsWith(AUDIT_SESSION_NS_PREFIX)) continue;
    if (Number(attached) > 0) continue;
    const createdEpoch = Number(created);
    const ageSeconds =
      Number.isFinite(createdEpoch) && nowEpochSeconds >= createdEpoch
        ? nowEpochSeconds - createdEpoch
        : -1;
    sessions.push({ channel: "tmux", name, ageSeconds });
  }
  return sessions;
}

export interface ScreenAuditSessionEntry {
  name: string;
  /** Socket file whose mtime approximates session start; null when the dir is unknown. */
  socketPath: string | null;
}

/** Parse `screen -ls` output into detached namespace entries (age comes from socket mtime). */
export function parseScreenDetachedAuditSessions(listing: string): ScreenAuditSessionEntry[] {
  const lines = listing.split(/\r?\n/);
  // The "N Sockets in <dir>." line trails the session list, so resolve it first.
  let sockdir: string | null = null;
  for (const line of lines) {
    const dirMatch = /^\d+\s+Sockets?\s+in\s+(.+)\.$/.exec(line);
    if (dirMatch?.[1]) sockdir = dirMatch[1];
  }
  const entries: ScreenAuditSessionEntry[] = [];
  for (const line of lines) {
    const m = /^\s+(\d+)\.(\S+)\s+\((.*)\)/.exec(line);
    if (!m) continue;
    const [, pid, name, marker] = m;
    if (!name || !name.startsWith(AUDIT_SESSION_NS_PREFIX)) continue;
    // "Detached" has a single t before "ached", so it never matches [Aa]ttached.
    if (marker && /[Aa]ttached/.test(marker)) continue;
    entries.push({ name, socketPath: sockdir ? path.join(sockdir, `${pid}.${name}`) : null });
  }
  return entries;
}

export function formatSessionAge(seconds: number): string {
  if (seconds >= 86_400) return `${Math.floor(seconds / 86_400)}d`;
  if (seconds >= 3_600) return `${Math.floor(seconds / 3_600)}h`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`;
  return `${seconds}s`;
}

/**
 * Detached `agent-kit-audit-*` sessions on this host (tmux and screen). Also
 * feeds the live agent roster (`agent-kit sessions --live`). Throws only on an
 * unexpected error; a missing tool is an empty list.
 */
export async function listDetachedAuditSessions(
  deps: { runCommand?: AuditSessionCommandRunner; now?: () => number } = {},
): Promise<DetachedAuditSession[]> {
  const run = deps.runCommand ?? runAuditSessionCommand;
  const nowMs = (deps.now ?? Date.now)();
  const [tmuxOut, screenOut] = await Promise.all([
    run("tmux", ["list-sessions", "-F", "#{session_name} #{session_attached} #{session_created}"]),
    run("screen", ["-ls"]),
  ]);
  const sessions: DetachedAuditSession[] = tmuxOut
    ? parseTmuxDetachedAuditSessions(tmuxOut, Math.floor(nowMs / 1000))
    : [];
  if (screenOut) {
    for (const entry of parseScreenDetachedAuditSessions(screenOut)) {
      let ageSeconds = -1;
      if (entry.socketPath) {
        try {
          const { mtimeMs } = await stat(entry.socketPath);
          if (nowMs >= mtimeMs) ageSeconds = Math.floor((nowMs - mtimeMs) / 1000);
        } catch {
          // Unknown age; the session is still counted.
        }
      }
      sessions.push({ channel: "screen", name: entry.name, ageSeconds });
    }
  }
  return sessions;
}

export async function detachedAuditSessionsSection(
  deps: { runCommand?: AuditSessionCommandRunner; now?: () => number } = {},
): Promise<string | null> {
  try {
    const sessions = await listDetachedAuditSessions(deps);
    if (sessions.length === 0) return null;
    const knownAges = sessions.map((s) => s.ageSeconds).filter((a) => a >= 0);
    const oldest = knownAges.length
      ? `oldest ~${formatSessionAge(Math.max(...knownAges))}`
      : "oldest age unknown";
    const noun = sessions.length === 1 ? "session" : "sessions";
    return `## Detached audit sessions (host)\n\n${sessions.length} detached \`agent-kit-audit-*\` PTY ${noun} on this host (${oldest}). These are external plan-review terminals: inspect with \`tmux attach -t <name>\` / \`screen -r <name>\`, or let the audit launcher's session GC dispose of them on the next spawn.`;
  } catch {
    // Fail-open: visibility must never break sessionStart.
    return null;
  }
}

/**
 * Agent check-in at session start (ADR 2026-07-26 Amend 2026-11-16 agent
 * check-in, points 4 and 5): who else is live in this workspace, from the
 * `agent-kit sessions --live` roster. The caller's own process chain and the
 * lease its session owns are excluded; audit sessions have their own section.
 * Nothing when alone. Bounded by a deadline and a size cap; fail-open.
 */
export const LIVE_AGENTS_SECTION_DEADLINE_MS = 3_000;
export const LIVE_AGENTS_SECTION_MAX_ROWS = 5;
export const LIVE_AGENTS_SECTION_MAX_WORKTREES = 3;
export const LIVE_AGENTS_SECTION_MAX_CHARS = 2_000;

export function formatLiveAgentsSection(roster: LiveRoster): string | null {
  const others = roster.rows.filter((r) => !r.self && r.kind !== "audit");
  const held = roster.lease.kind === "held";
  if (!held && others.length === 0) return null;
  const lines = ["## Other live agents in this workspace", "", formatRosterLease(roster)];
  for (const row of others.slice(0, LIVE_AGENTS_SECTION_MAX_ROWS)) {
    lines.push(formatRosterRow(row, roster.root));
  }
  if (others.length > LIVE_AGENTS_SECTION_MAX_ROWS) {
    lines.push(
      `  +${others.length - LIVE_AGENTS_SECTION_MAX_ROWS} more (agent-kit sessions --live)`,
    );
  }
  const busy = roster.worktrees.filter((w) => !w.self);
  if (busy.length > 0) {
    const shown = busy
      .slice(0, LIVE_AGENTS_SECTION_MAX_WORKTREES)
      .map((w) => w.path)
      .join(", ");
    const more =
      busy.length > LIVE_AGENTS_SECTION_MAX_WORKTREES
        ? ` (+${busy.length - LIVE_AGENTS_SECTION_MAX_WORKTREES} more)`
        : "";
    lines.push(`Worktrees in use by a live process (never reuse them): ${shown}${more}`);
  }
  lines.push(
    "",
    held
      ? "Another live session holds the queue lease: do not write Plan, Next to-dos, queue fields or plan to-do status, and do not dispatch; report the lease line instead. Re-check with `agent-kit queue lease`."
      : "Check in with `agent-kit queue lease` before each Ask and before each write to Plan, Next to-dos, queue fields or plan to-do status; held by another live session means stop and report that line.",
  );
  let text = lines.join("\n");
  if (text.length > LIVE_AGENTS_SECTION_MAX_CHARS) {
    text = `${text.slice(0, LIVE_AGENTS_SECTION_MAX_CHARS - 40).trimEnd()}\n  … (agent-kit sessions --live)`;
  }
  return text;
}

export async function liveAgentsSection(
  root: string,
  deps: { collect?: (root: string) => Promise<LiveRoster>; deadlineMs?: number } = {},
): Promise<string | null> {
  try {
    const collect =
      deps.collect ?? ((r: string) => collectLiveRoster(r, { listAudit: async () => [] }));
    const roster = await withDeadline(
      collect(root),
      deps.deadlineMs ?? LIVE_AGENTS_SECTION_DEADLINE_MS,
    );
    return roster ? formatLiveAgentsSection(roster) : null;
  } catch {
    // Fail-open: the check-in must never break sessionStart.
    return null;
  }
}

/**
 * Factory only: when this process is `<root>/packages/cli/dist/index.js` (the hook
 * resolver picked the project dist), one line naming a dist built from older source.
 * One git call per session, never in the guard path; consumers (no packages/cli)
 * and any error say nothing.
 */
export async function factoryCliDistSection(
  scriptPath: string | null | undefined,
  deps: { git?: GitRunner } = {},
): Promise<string | null> {
  try {
    const root = factoryRootFromScript(scriptPath ?? undefined);
    if (!root) return null;
    const gap = describeCliDistFreshness(await assessCliDistFreshness(root, deps));
    return gap ? `Factory hooks: ${gap}; ${CLI_DIST_STALE_FIX}.` : null;
  } catch {
    return null;
  }
}

export async function buildSessionStartAdditionalContext(
  rootDir: string,
  _payload: SessionStartPayload = {},
  deps: {
    spawnFn?: CursorAwarenessSpawn;
    deadlineMs?: number;
    liveRoster?: (root: string) => Promise<LiveRoster>;
    /** Seams for the machine update notice (tests: env, fetch, files, now). */
    updateNotice?: UpdateNoticeOptions;
    /** Consumer host; `pi` adds the numbered-list HITL section after the hard rules. */
    host?: SessionStartHookFormat;
    /** Running CLI script (default `process.argv[1]`); null skips the factory dist check. */
    cliScript?: string | null;
    /** Git seam for the factory dist check. */
    git?: GitRunner;
  } = {},
): Promise<{ additional_context: string }> {
  const root = path.resolve(rootDir);
  // Started first so the roster's ps / git shell-outs overlap the other sections.
  const liveAgentsPending = liveAgentsSection(root, { collect: deps.liveRoster });
  const factoryDistPending = factoryCliDistSection(
    deps.cliScript === undefined ? process.argv[1] : deps.cliScript,
    { git: deps.git },
  );
  const handoffPath = path.join(root, HANDOFF_REL);
  const handoffFull = await readFull(handoffPath);
  const handoff = capHandoffExcerpt(handoffFull);
  const parts: string[] = [HARD_RULES];
  if (deps.host === "pi") parts.push(PI_HOST_HITL);

  if (await l0Present(root)) {
    const readiness = await readinessSection(root);
    if (readiness) parts.push(readiness);
  }

  const dogfood = await dogfoodInboxSection(root);
  if (dogfood) parts.push(dogfood);

  const colonyHost = colonyHostSection();
  if (colonyHost) parts.push(colonyHost);

  const factoryDist = await factoryDistPending.catch(() => null);
  if (factoryDist) parts.push(factoryDist);

  // The three spawn-backed nudges run concurrently, each capped by a deadline that
  // kills its children, so one hung check cannot stall sessionStart. parts[] order
  // is unchanged. Children run without --stamp: the parent is the single writer of
  // config.json and stamps sequentially afterwards (no lost read-modify-writes).
  const deadlineMs = deps.deadlineMs ?? SESSION_START_SECTION_DEADLINE_MS;
  const newAttempt = (): SectionAttempt => ({ spawned: false, timedOut: false, result: null });
  const updateAttempt = newAttempt();
  const cursorAttempt = newAttempt();
  const inboundAttempt = newAttempt();
  const runSection = (
    section: (root: string, sectionDeps: SessionStartSpawnDeps) => Promise<string | null>,
    attempt: SectionAttempt,
  ): Promise<string | null> =>
    runSectionWithDeadline(section, root, deps.spawnFn, deadlineMs, attempt);
  const [updateNotice, updateNudge, cursorNudge, inboundNudge] = await Promise.all([
    updateNoticeSection(root, deps.updateNotice).catch(() => null),
    runSection(updateCheckSection, updateAttempt),
    runSection(cursorAwarenessSection, cursorAttempt),
    runSection(publicInboundSection, inboundAttempt),
  ]);
  await stampSectionAttempts(root, updateAttempt, cursorAttempt, inboundAttempt);
  // One update line: the machine notice wins over the legacy per-repo nudge
  // (explicit `updateCheck.enabled: true` only) when both have something to say.
  if (updateNotice) parts.push(updateNotice);
  else if (updateNudge) parts.push(updateNudge);
  if (cursorNudge) parts.push(cursorNudge);
  if (inboundNudge) parts.push(inboundNudge);

  // Belt and suspenders on top of the section's own try/catch: this section has no
  // config gate, so it runs on every sessionStart and must stay fail-open.
  const liveAgents = await liveAgentsPending.catch(() => null);
  if (liveAgents) parts.push(liveAgents);
  const auditSessions = await detachedAuditSessionsSection().catch(() => null);
  if (auditSessions) parts.push(auditSessions);

  const formatWarnings = validateHandoffText(handoffFull);
  if (formatWarnings.length) {
    const bullet = formatWarnings.map((w) => `- ${w.message}`).join("\n");
    parts.push(
      `## HANDOFF format warning (Mission Control)\n\n${bullet}\n\nRewrite machine lists as \`- **Field:**\` bullets before trusting Checklist / Current mission.`,
    );
  }

  if (handoff.text) {
    const truncated = handoff.truncatedLines + handoff.machineTruncated;
    const capped = truncated > 0 || handoff.droppedLines > 0;
    const note = capped
      ? `\n\n_Excerpt capped at ${Math.round(HANDOFF_EXCERPT_MAX_BYTES / 1024)} KB (${truncated} lines truncated, ${handoff.droppedLines} dropped); read \`.cursor/HANDOFF.md\` for the full entries._`
      : "";
    parts.push(`## Current HANDOFF.md (excerpt)\n\n${handoff.text}${note}`);
  } else {
    parts.push(
      "## HANDOFF.md\n\nNo handoff file yet. If starting work, create a plan with to-dos first (`/start-project`).",
    );
  }

  const pendingPlans = await pendingPlansSection(root);
  if (pendingPlans) parts.push(pendingPlans);

  return { additional_context: parts.join("\n\n") };
}

/** Sequential, fail-open stamps for the attempted spawn-backed sections. */
async function stampSectionAttempts(
  root: string,
  updateAttempt: SectionAttempt,
  cursorAttempt: SectionAttempt,
  inboundAttempt: SectionAttempt,
): Promise<void> {
  if (sectionAttemptNeedsStamp(updateAttempt)) {
    try {
      await stampLastCheckedAt(root);
    } catch {
      // Stamp is best-effort; sessionStart never fails on it.
    }
  }
  if (sectionAttemptNeedsStamp(cursorAttempt)) {
    try {
      // Same target and baseline the child used: prefs live at the inventory root;
      // only a string latest version moves lastSeenCursorVersion (null would wipe it).
      const latest = cursorAttempt.result?.latestCursorVersion;
      await stampCursorUpdateCheck(
        (await resolveInventoryRoot(root)) ?? root,
        typeof latest === "string" ? { lastSeenCursorVersion: latest } : {},
      );
    } catch {
      // Stamp is best-effort; sessionStart never fails on it.
    }
  }
  if (sectionAttemptNeedsStamp(inboundAttempt)) {
    try {
      await stampPublicInboundCheck(root);
    } catch {
      // Stamp is best-effort; sessionStart never fails on it.
    }
  }
}

async function pendingPlansSection(root: string): Promise<string | null> {
  try {
    const index = await writePlanIndex(root);
    return formatPlanIndexSection(index);
  } catch {
    return null;
  }
}

export function resolveSessionRoot(payload: SessionStartPayload, cwd = process.cwd()): string {
  const roots = payload.workspace_roots;
  if (Array.isArray(roots) && typeof roots[0] === "string" && roots[0]) {
    return roots[0];
  }
  return cwd;
}
