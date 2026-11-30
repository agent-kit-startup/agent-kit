import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { defineCommand } from "citty";
import { parsePlanFrontmatter } from "../plan-index/plan-index.js";
import {
  CLAUDE_MAX_BUDGET_USD_ENV,
  CLAUDE_MAX_TURNS_ENV,
  claudeRunCaps,
  RedactingStreamBuffer,
  redactSecrets,
} from "../plan-loop/backends.js";
import type { WhichFn } from "../plan-loop/detect.js";
import { detectAgentBackend, listDetectBackendIds } from "../plan-loop/detect.js";
import {
  classifySlash,
  normalizeSlashName,
  promoteBlockedMessage,
  unknownSlashMessage,
} from "../plan-loop/dispatch.js";
import { isPlanExhaustedReason } from "../plan-loop/external-review.js";
import {
  defaultExec,
  type ExecFn,
  GATE_EXIT_MARKER_RELPATH,
  type GateExitOutcome,
  gateExitRedactions,
  gateExitStamp,
  type LandGateExitOptions,
  type LandGateExitResult,
  landGateExit,
  listGateExitBranches,
  readGateExitMarker,
  resolveGateExitRefs,
  writeGateExitMarker,
} from "../plan-loop/gate-exit.js";
import { HITL_UNANSWERED_EXIT_CODE } from "../plan-loop/hitl-relay.js";
import {
  loadRolesContext,
  resolveReviewJobRole,
  resolveWorkerRole,
} from "../plan-loop/model-roles.js";
import { countPendingTodos, readPlan, resolveActivePlanPath } from "../plan-loop/plan-state.js";
import { createNonceStripper, RESULT_NONCE_STDIN_ENV } from "../plan-loop/result-nonce.js";
import {
  parseReviewPackMaxBytes,
  REVIEW_BACKENDS,
  REVIEW_PACK_DEFAULT_MAX_BYTES,
  REVIEW_PACK_SLASH,
  reviewBackendMessage,
} from "../plan-loop/review-job.js";
import { isNoProgressLine, NO_PROGRESS_REASON, parseAgentStopLine } from "../plan-loop/sentinel.js";
import { parseResultLine } from "../plan-loop/stream-render.js";
import { ensurePathIgnored } from "../utils/git-local-exclude.js";
import { ensureLoopLogsDir, runnerStatePaths } from "../utils/kit-paths.js";
import { logger } from "../utils/logger.js";

/**
 * Countdown: the gate-aware one-shot launcher (ADR
 * 2026-10-08_countdown-coming-home-generic-lane point 1). An external timer
 * (cron, a systemd timer, a CI schedule) invokes it; it is never a daemon and
 * never a second tick dialect. Each fire fetches, refuses to start while a
 * gate exit is pending, on a dirty root tree, or while an unmerged gate-exit
 * branch has no marker, then runs exactly one existing headless dispatch as a
 * child (`run-plan`, `run <slash>` or the review job `run review-pack`, always
 * with `--no-hitl --land-on-gate`)
 * under a wall-clock window and a stall timer. A window overrun or a stall is
 * Circuit's Dead: the child is stopped (SIGTERM, then SIGKILL) and the cause
 * lands in the log and in a gate-exit note. A gate is never answered.
 */

export const COUNTDOWN_EXIT = {
  completed: 0,
  usage: 1,
  /**
   * A gate exit is pending, the run reached a gate, or `--budget-remaining`
   * does not cover the job: waits for the operator.
   */
  pending: 2,
  /**
   * Circuit's Dead: failed, stalled, over the window, dirty tree, fetch
   * failed, or a tick that reported `continue` without progress.
   */
  circuitsDead: 3,
  /**
   * Needs operator: the tick ended because the agent requested a stop (a
   * question, nothing implementable) while to-dos remain. A stop on an
   * exhausted plan stays 0.
   */
  needsOperator: 5,
} as const;

/** Prefix of the one machine-readable line Countdown prints last on stdout. */
export const COUNTDOWN_RESULT_PREFIX = "AGENT_KIT_RESULT";

export type CountdownOutcome = "ok" | "needs-operator" | "broken";

/**
 * The `AGENT_KIT_RESULT` payload. Field order is the printed order; a later
 * field (for example a cost) is appended, never inserted.
 */
export interface CountdownResultRecord {
  outcome: CountdownOutcome;
  reason: string;
  /** Workspace basename. */
  repo: string;
  /** Active plan file basename, or null when there is none (or the job is not a tick). */
  plan: string | null;
  /** The single in_progress to-do id after the run, or null when not exactly one. */
  todo: string | null;
  exit: number;
  /**
   * What the job's agent sessions reported spending, in USD (as printed by the
   * job, so rounded to cents above $0.10), or null when nothing was reported
   * (no job ran, or a backend that reports no cost) or when any session's cost
   * could not be priced (`cost_basis: "unknown"`). Never a guess.
   */
  cost_usd: number | null;
  /**
   * The figure the job's sessions reported, priced or not (claude prints a
   * `total_cost_usd` even for a model it cannot price), summed the same way;
   * null when nothing was reported. Equal to `cost_usd` when every session was
   * priced. A budget caller that wants a conservative ceiling sums this field.
   */
  cost_usd_reported: number | null;
  /** `unknown` when any session's cost could not be priced, else null. */
  cost_basis: "unknown" | null;
}

/** 0 ok; 2 and 5 wait for the operator; 3 and a usage error (1) are broken. */
export function countdownOutcome(exitCode: number): CountdownOutcome {
  if (exitCode === COUNTDOWN_EXIT.completed) return "ok";
  if (exitCode === COUNTDOWN_EXIT.pending || exitCode === COUNTDOWN_EXIT.needsOperator) {
    return "needs-operator";
  }
  return "broken";
}

export function formatCountdownResultLine(record: CountdownResultRecord): string {
  return `${COUNTDOWN_RESULT_PREFIX} ${JSON.stringify(record)}`;
}

/**
 * The last agent stop the child `run-plan` printed, read from its whole
 * (line-buffered, redacted) output lines. Null when the run had none.
 */
export function createAgentStopWatcher(): {
  push(text: string): void;
  reason(): string | null;
} {
  let last: string | null = null;
  let partial = "";
  return {
    push(text) {
      const lines = (partial + text).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        const hit = parseAgentStopLine(line);
        if (hit !== null) last = hit;
      }
    },
    reason() {
      const hit = partial ? parseAgentStopLine(partial) : null;
      return hit ?? last;
    },
  };
}

/** A job's spend as {@link createCostWatcher} read it. */
export interface WatchedCost {
  /** The reported total, or null when any figure was unpriced (or none was printed). */
  costUsd: number | null;
  /** The reported total, priced or not; null when no result line carried a figure. */
  reportedUsd: number | null;
  /** `unknown` once any result line said `cost unknown`. */
  costBasis: "unknown" | null;
}

/**
 * The job's spend, read from the result lines its agent sessions printed
 * (`parseResultLine`). Only a line that carries this fire's `nonce` counts:
 * the child's terminal renderer writes it in front of the result lines it
 * renders from real `result` events, and nothing else in the child's output
 * can carry it (the nonce reaches the child on stdin and Countdown strips it
 * before echoing or logging). A result line printed by the agent, a tool, a
 * hook or repository content, priced or `cost unknown`, is ignored, so it can
 * neither null `costUsd` nor change either figure. The parse starts after the
 * nonce, wherever it sits in the line (an unterminated stderr fragment can
 * precede it).
 *
 * Sessions add up (ticks, a post-tick review); within one session a `session
 * total` figure replaces the session's previous one, since claude reports a
 * running total. A running total never shrinks, so a `session total` figure
 * below the previous one is added instead.
 *
 * Every figure is summed, priced or not, into `reportedUsd`. One genuine
 * `cost unknown` line (claude could not price the model) makes `costUsd` null
 * for the whole job, never a partial sum, and `costBasis` `unknown`;
 * `reportedUsd` keeps the reported figure, so a budget caller sums
 * `cost_usd_reported // cost_usd // 0` and fails closed.
 */
export function createCostWatcher(nonce: string): {
  push(text: string): void;
  costUsd(): number | null;
  cost(): WatchedCost;
} {
  let total = 0;
  let seen = false;
  let unpriced = false;
  let last: number | null = null;
  let partial = "";
  const take = (line: string) => {
    const at = nonce ? line.indexOf(nonce) : -1;
    if (at === -1) return;
    const hit = parseResultLine(line.slice(at + nonce.length));
    if (hit === null) return;
    if (hit.costBasis === "unknown") unpriced = true;
    const figure = hit.reportedUsd;
    if (figure === null) return;
    const replaces = hit.sessionTotal && last !== null && figure >= last;
    total += replaces && last !== null ? figure - last : figure;
    last = figure;
    seen = true;
  };
  const cost = (): WatchedCost => {
    if (partial) {
      take(partial);
      partial = "";
    }
    const reportedUsd = seen ? Math.round(total * 1e6) / 1e6 : null;
    return {
      costUsd: unpriced ? null : reportedUsd,
      reportedUsd,
      costBasis: unpriced ? "unknown" : null,
    };
  };
  return {
    push(text) {
      const lines = (partial + text).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) take(line);
    },
    costUsd: () => cost().costUsd,
    cost,
  };
}

/** Whether the child `run-plan` printed its no-progress stop line ({@link isNoProgressLine}). */
export function createNoProgressWatcher(): {
  push(text: string): void;
  seen(): boolean;
} {
  let hit = false;
  let partial = "";
  return {
    push(text) {
      const lines = (partial + text).split("\n");
      partial = lines.pop() ?? "";
      if (lines.some(isNoProgressLine)) hit = true;
    },
    seen: () => hit || (partial !== "" && isNoProgressLine(partial)),
  };
}

/** Gitignored per-fire spend ledger (KIT_OWNED_IGNORE_PATTERNS), append-only NDJSON. */
export const COST_LEDGER_RELPATH = ".cursor/context/cost-ledger.ndjson";

/**
 * One ledger line. Field order is the written order; null where unknown. A
 * later field is appended, never inserted.
 */
export interface CostLedgerEntry {
  /** ISO 8601 time of the fire. */
  at: string;
  repo: string;
  plan: string | null;
  todo: string | null;
  job: string;
  backend: string | null;
  /** The model Countdown passed to the job, or null for the backend's default. */
  model: string | null;
  cost_usd: number | null;
  /** Not printed by the job today: always null. */
  input_tokens: number | null;
  output_tokens: number | null;
  exit: number;
  outcome: CountdownOutcome;
  /** See {@link CountdownResultRecord.cost_usd_reported}. */
  cost_usd_reported: number | null;
  /** See {@link CountdownResultRecord.cost_basis}. */
  cost_basis: "unknown" | null;
}

export function formatCostLedgerLine(entry: CostLedgerEntry): string {
  return `${JSON.stringify(entry)}\n`;
}

/**
 * Append one line to the cost ledger. The ledger must never dirty the tree
 * (the next fire would refuse it), so a repository whose ignore rules miss it
 * gets a clone-local `.git/info/exclude` line first; when that fails nothing
 * is written. Returns null on success, else a one-line reason. Never throws.
 */
export async function appendCostLedger(opts: {
  root: string;
  env: NodeJS.ProcessEnv;
  exec: ExecFn;
  entry: CostLedgerEntry;
}): Promise<string | null> {
  try {
    const git = (args: readonly string[]) =>
      opts.exec("git", args, { cwd: opts.root, env: opts.env });
    if (!(await ensurePathIgnored(git, opts.root, COST_LEDGER_RELPATH))) {
      return `${COST_LEDGER_RELPATH} is not ignored by git and could not be added to .git/info/exclude`;
    }
    const file = path.join(opts.root, COST_LEDGER_RELPATH);
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, formatCostLedgerLine(opts.entry), "utf8");
    return null;
  } catch (err) {
    return String(err instanceof Error ? err.message : err);
  }
}

/**
 * Parse `--budget-remaining`: null when not given, a number (any sign), or a
 * usage message for a value that is not a number (an empty value included:
 * a wrapper whose computation came out empty must not run unchecked).
 */
export function parseBudgetRemaining(raw: string | number | undefined): number | null | string {
  if (raw === undefined) return null;
  const text = String(raw).trim();
  const value = Number(text);
  if (!text || !Number.isFinite(value)) return "--budget-remaining must be a number (USD)";
  return value;
}

function usd(value: number): string {
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toFixed(2)}`;
}

/**
 * Why a fire with `remaining` USD left must not start, or null when it may:
 * nothing left, or less than the per-tick cap (`AGENT_KIT_CLAUDE_MAX_BUDGET_USD`)
 * times the ticks this fire may run.
 */
export function budgetRefusal(input: {
  remaining: number;
  capUsd: number | undefined;
  ticks: number;
}): string | null {
  if (input.remaining <= 0) return `budget: ${usd(input.remaining)} remaining; nothing left`;
  if (input.capUsd === undefined) return null;
  const need = input.capUsd * input.ticks;
  if (input.remaining >= need) return null;
  const per =
    input.ticks === 1
      ? `${CLAUDE_MAX_BUDGET_USD_ENV}=${input.capUsd}`
      : `${CLAUDE_MAX_BUDGET_USD_ENV}=${input.capUsd} x ${input.ticks} ticks`;
  return `budget: ${usd(input.remaining)} remaining is below the cap of this fire (${usd(need)}, ${per})`;
}

export const COUNTDOWN_JOBS = ["tick", "dispatch", "review"] as const;
export type CountdownJob = (typeof COUNTDOWN_JOBS)[number];

export const COUNTDOWN_DEFAULT_MAX_TICKS = 1;
export const COUNTDOWN_DEFAULT_WINDOW_MIN = 120;
export const COUNTDOWN_DEFAULT_STALL_MIN = 20;
/** ms between SIGTERM and SIGKILL when Circuit's Dead stops the child. */
export const COUNTDOWN_KILL_GRACE_MS = 30_000;

export type CircuitsDeadCause = "window" | "stall";

/** One running child job; the seam the tests replace with a fake child. */
export interface JobHandle {
  /** Receives every stdout/stderr chunk (decoded text). */
  onData(listener: (text: string) => void): void;
  kill(signal: NodeJS.Signals): void;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

export type SpawnJob = (
  args: readonly string[],
  opts: {
    cwd: string;
    /** Carries {@link RESULT_NONCE_STDIN_ENV}: the child reads `resultNonce` from stdin. */
    env: NodeJS.ProcessEnv;
    /** This fire's result-line nonce, written to the child's stdin (never env or argv). */
    resultNonce: string;
  },
) => JobHandle;

/**
 * Spawn this CLI again (`node <cli entry> <args>`) in its own process group,
 * so a kill reaches the agent binary the child started as well. The fire's
 * result-line nonce goes to the child's stdin, then stdin ends.
 */
export const defaultSpawnJob: SpawnJob = (args, opts) => {
  const entry = process.argv[1] ?? "";
  const group = process.platform !== "win32";
  const child = spawn(process.execPath, [entry, ...args], {
    cwd: opts.cwd,
    env: opts.env,
    detached: group,
    stdio: ["pipe", "pipe", "pipe"],
  });
  // EPIPE after the child died is not a job failure; its exit code is.
  child.stdin?.on("error", () => {});
  child.stdin?.end(`${opts.resultNonce}\n`);
  const listeners: Array<(text: string) => void> = [];
  const emit = (text: string) => {
    for (const l of listeners) l(text);
  };
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (t: string) => emit(t));
  child.stderr?.on("data", (t: string) => emit(t));
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once("error", (err) => {
      emit(`countdown: could not start the job: ${String(err)}\n`);
      resolve({ code: 1, signal: null });
    });
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  return {
    onData: (listener) => listeners.push(listener),
    kill: (signal) => {
      try {
        if (group && child.pid) process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch {
        child.kill(signal);
      }
    },
    exited,
  };
};

export interface SuperviseOptions {
  windowMs: number;
  stallMs: number;
  killGraceMs: number;
  onData?: (text: string) => void;
  onCircuitsDead?: (cause: CircuitsDeadCause) => void;
}

export interface SuperviseResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  circuitsDead: CircuitsDeadCause | null;
}

/**
 * Wait for the child under two caps. Any output is a stream event and
 * resets the stall timer. On a window overrun or a stall the child gets
 * SIGTERM, then SIGKILL after the grace period.
 */
export async function superviseJob(
  handle: JobHandle,
  opts: SuperviseOptions,
): Promise<SuperviseResult> {
  let dead: CircuitsDeadCause | null = null;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = (cause: CircuitsDeadCause) => {
    if (dead) return;
    dead = cause;
    opts.onCircuitsDead?.(cause);
    handle.kill("SIGTERM");
    killTimer = setTimeout(() => handle.kill("SIGKILL"), opts.killGraceMs);
  };
  const windowTimer = setTimeout(() => stop("window"), opts.windowMs);
  let stallTimer = setTimeout(() => stop("stall"), opts.stallMs);
  handle.onData((text) => {
    opts.onData?.(text);
    if (dead) return;
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => stop("stall"), opts.stallMs);
  });
  try {
    const exit = await handle.exited;
    return { ...exit, circuitsDead: dead };
  } finally {
    clearTimeout(windowTimer);
    clearTimeout(stallTimer);
    if (killTimer) clearTimeout(killTimer);
  }
}

/**
 * Countdown exit code from the child's end: 0 completed; 2 when the child
 * stopped at a gate (inner `--no-hitl` exit 4) or left a new gate exit
 * pending; 5 (needs operator) when a tick that exited 0 ended on an agent
 * stop while to-dos remain (`needsOperator`); 3 (Circuit's Dead) for a
 * window overrun, a stall, a signal or any other failure. A pending gate
 * wins over an agent stop. Countdown never returns 4 itself.
 */
export function countdownExitCode(input: {
  code: number | null;
  circuitsDead: CircuitsDeadCause | null;
  pendingGrew: boolean;
  needsOperator?: boolean;
}): number {
  if (input.circuitsDead) return COUNTDOWN_EXIT.circuitsDead;
  if (input.code === 0) {
    if (input.pendingGrew) return COUNTDOWN_EXIT.pending;
    return input.needsOperator ? COUNTDOWN_EXIT.needsOperator : COUNTDOWN_EXIT.completed;
  }
  if (input.code === HITL_UNANSWERED_EXIT_CODE) return COUNTDOWN_EXIT.pending;
  return COUNTDOWN_EXIT.circuitsDead;
}

/** Arguments of the one headless job a fire runs (always `--no-hitl --land-on-gate`). */
export function countdownChildArgs(input: {
  job: CountdownJob;
  slash?: string;
  backend: string;
  maxTicks: number;
  model?: string;
  /** Review job only: the diff pack ceiling in bytes. */
  maxPackBytes?: number;
  /** Review job only: review branches unchanged since the last review too. */
  includeReviewed?: boolean;
}): string[] {
  const head =
    input.job === "tick"
      ? ["run-plan"]
      : input.job === "review"
        ? ["run", REVIEW_PACK_SLASH]
        : ["run", normalizeSlashName(input.slash ?? "")];
  return [
    ...head,
    "--backend",
    input.backend,
    ...(input.job === "review"
      ? [
          "--max-pack-bytes",
          String(input.maxPackBytes ?? REVIEW_PACK_DEFAULT_MAX_BYTES),
          ...(input.includeReviewed ? ["--include-reviewed"] : []),
        ]
      : ["--max-ticks", String(input.maxTicks)]),
    "--no-hitl",
    "--land-on-gate",
    "--plain",
    ...(input.model ? ["--model", input.model] : []),
  ];
}

export type PreflightResult =
  | { ok: true; pendingBefore: number; base: string }
  | { ok: false; exitCode: number; reason: string };

/**
 * The refusals that run before any agent starts, in ADR order: fetch, a
 * pending gate exit (records `skipped <stamp>`), a dirty root tree, an
 * unmerged gate-exit branch with no marker entry.
 */
export async function countdownPreflight(opts: {
  root: string;
  env: NodeJS.ProcessEnv;
  exec: ExecFn;
  now: Date;
  log: (line: string) => void;
}): Promise<PreflightResult> {
  const git = (args: readonly string[]) =>
    opts.exec("git", args, { cwd: opts.root, env: opts.env });
  const first = (text: string) => text.trim().split("\n")[0] ?? "";

  const top = await git(["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) {
    return { ok: false, exitCode: COUNTDOWN_EXIT.usage, reason: "not a git repository" };
  }

  const origin = await git(["remote", "get-url", "origin"]);
  const hasOrigin = origin.code === 0 && origin.stdout.trim().length > 0;
  if (hasOrigin) {
    const fetched = await git(["fetch", "--prune", "--quiet", "origin"]);
    if (fetched.code !== 0) {
      return {
        ok: false,
        exitCode: COUNTDOWN_EXIT.circuitsDead,
        reason: `Circuit's Dead: git fetch --prune failed (${first(fetched.stderr)}); pending gate-exit branches cannot be checked`,
      };
    }
    opts.log("fetched origin (--prune)");
  } else {
    opts.log("no `origin` remote: nothing fetched; checking local gate-exit branches");
  }

  const marker = await readGateExitMarker(opts.root);
  if (marker.kind === "invalid") {
    return {
      ok: false,
      exitCode: COUNTDOWN_EXIT.pending,
      reason: `${GATE_EXIT_MARKER_RELPATH} is unreadable (${marker.detail}); not starting into an unknown gate state`,
    };
  }
  const pending = marker.kind === "ok" ? marker.marker.pending : [];
  if (marker.kind === "ok" && pending.length > 0) {
    const skipped = `skipped ${gateExitStamp(opts.now)}`;
    try {
      await writeGateExitMarker(opts.root, {
        ...marker.marker,
        skipped: [...marker.marker.skipped, skipped],
      });
      opts.log(`recorded \`${skipped}\` in ${GATE_EXIT_MARKER_RELPATH}`);
    } catch (err) {
      opts.log(`could not record the skipped run in ${GATE_EXIT_MARKER_RELPATH}: ${String(err)}`);
    }
    const stamps = pending.map((e) => e.stamp).join(", ");
    return {
      ok: false,
      exitCode: COUNTDOWN_EXIT.pending,
      reason: `gate exit pending (${stamps}); triage it before the next run`,
    };
  }

  const status = await git(["status", "--porcelain"]);
  const dirty = status.stdout.split("\n").filter((l) => l.trim()).length;
  if (status.code !== 0 || dirty > 0) {
    return {
      ok: false,
      exitCode: COUNTDOWN_EXIT.circuitsDead,
      reason:
        status.code !== 0
          ? `Circuit's Dead: git status failed (${first(status.stderr)})`
          : `Circuit's Dead: the working tree is dirty (${dirty} path(s)); reported, not cleaned`,
    };
  }

  // Unmerged gate-exit branches against origin/<base> (or the landing's fallbacks).
  const refs = await resolveGateExitRefs(git, hasOrigin);
  const unmerged = await listGateExitBranches(git, refs, { unmergedOnly: true });
  if (unmerged.ok && unmerged.branches.length > 0) {
    return {
      ok: false,
      exitCode: COUNTDOWN_EXIT.pending,
      reason: `unmerged gate-exit branch(es) with no marker entry: ${unmerged.branches.join(", ")}; merge or discard them first`,
    };
  }
  return { ok: true, pendingBefore: pending.length, base: refs.base };
}

export interface ExecuteCountdownInput {
  cwd: string;
  job: string;
  slash?: string;
  backend: string;
  model?: string;
  maxTicks: string | number;
  /** Review job only: `--max-pack-bytes` (default 98304). */
  maxPackBytes?: string | number;
  /** Review job only: `--include-reviewed`. */
  includeReviewed?: boolean;
  windowMin: string | number;
  stallMin: string | number;
  /** `--budget-remaining <usd>`: refuse (exit 2) when it does not cover the fire. */
  budgetRemaining?: string | number;
  env?: NodeJS.ProcessEnv;
  now?: Date;
  exec?: ExecFn;
  spawnJob?: SpawnJob;
  whichFn?: WhichFn;
  land?: (opts: LandGateExitOptions) => Promise<LandGateExitResult>;
  killGraceMs?: number;
  /** Terminal sink (default: process.stdout). */
  write?: (text: string) => void;
  /** Forward SIGINT/SIGTERM sent to this process to the child group (CLI only). */
  forwardSignals?: boolean;
}

export interface ExecuteCountdownResult {
  exitCode: number;
  error?: string;
  logPath?: string;
  /** What the `AGENT_KIT_RESULT` line printed. */
  result: CountdownResultRecord;
}

/** One run's end before the result line is added. */
interface CountdownEnd {
  exitCode: number;
  error?: string;
  logPath?: string;
  reason: string;
  plan?: string | null;
  todo?: string | null;
  /** Validated job and the backend / model it ran with (ledger fields). */
  job?: string;
  backend?: string | null;
  model?: string | null;
  cost?: WatchedCost;
}

function positive(raw: string | number, flag: string, integer: boolean): number | string {
  const value = integer ? Number.parseInt(String(raw), 10) : Number.parseFloat(String(raw));
  if (!Number.isFinite(value) || value <= 0 || (integer && String(value) !== String(raw).trim())) {
    return `${flag} must be a positive ${integer ? "integer" : "number"}`;
  }
  return value;
}

/**
 * One Countdown fire. Every path, usage errors and refusals included, ends
 * with exactly one `AGENT_KIT_RESULT {...}` line, the last one written to
 * stdout (and to the run log when there is one). Every fire except a usage
 * error first appends one line to the cost ledger; a ledger failure prints
 * one warning line and never changes the exit code.
 */
export async function executeCountdown(
  input: ExecuteCountdownInput,
): Promise<ExecuteCountdownResult> {
  const write = input.write ?? ((text: string) => process.stdout.write(text));
  const root = path.resolve(input.cwd);
  const env = input.env ?? process.env;
  const now = input.now ?? new Date();
  const end = await runCountdown({ ...input, write, now });
  const red = (text: string) => redactSecrets(text, gateExitRedactions(env));
  const result: CountdownResultRecord = {
    outcome: countdownOutcome(end.exitCode),
    reason: red(end.reason).replace(/\s+/g, " ").trim(),
    repo: path.basename(root),
    plan: end.plan ?? null,
    todo: end.todo ?? null,
    exit: end.exitCode,
    cost_usd: end.cost?.costUsd ?? null,
    cost_usd_reported: end.cost?.reportedUsd ?? null,
    cost_basis: end.cost?.costBasis ?? null,
  };
  if (end.exitCode !== COUNTDOWN_EXIT.usage && end.job) {
    const failed = await appendCostLedger({
      root,
      env,
      exec: input.exec ?? defaultExec,
      entry: {
        at: now.toISOString(),
        repo: result.repo,
        plan: result.plan,
        todo: result.todo,
        job: end.job,
        backend: end.backend ?? null,
        model: end.model ?? null,
        cost_usd: result.cost_usd,
        input_tokens: null,
        output_tokens: null,
        exit: result.exit,
        outcome: result.outcome,
        cost_usd_reported: result.cost_usd_reported,
        cost_basis: result.cost_basis,
      },
    });
    if (failed !== null) {
      const warning = `${red(`countdown: warning: cost ledger not written: ${failed}`).replace(/\s+/g, " ").trim()}\n`;
      write(warning);
      if (end.logPath) await appendFile(end.logPath, warning, "utf8").catch(() => undefined);
    }
  }
  const line = `${formatCountdownResultLine(result)}\n`;
  write(line);
  if (end.logPath) await appendFile(end.logPath, line, "utf8").catch(() => undefined);
  return {
    exitCode: end.exitCode,
    ...(end.error ? { error: end.error } : {}),
    ...(end.logPath ? { logPath: end.logPath } : {}),
    result,
  };
}

/** The single in_progress to-do id of a plan, or null when there is not exactly one. */
function inProgressTodo(raw: string): string | null {
  const active = parsePlanFrontmatter(raw).todos.filter((t) => t.status === "in_progress");
  return active.length === 1 ? (active[0]?.id ?? null) : null;
}

async function runCountdown(
  input: ExecuteCountdownInput & { write: (text: string) => void },
): Promise<CountdownEnd> {
  const root = path.resolve(input.cwd);
  const env = input.env ?? process.env;
  const exec = input.exec ?? defaultExec;
  const now = input.now ?? new Date();
  const write = input.write;
  const usage = (error: string): CountdownEnd => ({
    exitCode: COUNTDOWN_EXIT.usage,
    error,
    reason: `usage: ${error}`,
  });

  // Promotion is refused before anything else, exactly as `agent-kit run` refuses it.
  const slash = normalizeSlashName(input.slash ?? "");
  const job = String(input.job).trim();
  for (const name of [slash, job]) {
    if (name && classifySlash(name) === "promote-blocked")
      return usage(promoteBlockedMessage(name));
  }
  if (!(COUNTDOWN_JOBS as readonly string[]).includes(job)) {
    return usage(`--job must be one of: ${COUNTDOWN_JOBS.join(", ")}`);
  }
  if (job === "dispatch") {
    if (!slash) return usage("--job dispatch needs --slash <name> (e.g. --slash backlog-add)");
    if (classifySlash(slash) === "unknown") return usage(unknownSlashMessage(slash));
  } else if (slash) {
    return usage("--slash only applies to --job dispatch");
  }
  const maxTicks = positive(input.maxTicks, "--max-ticks", true);
  const windowMin = positive(input.windowMin, "--window-min", false);
  const stallMin = positive(input.stallMin, "--stall-min", false);
  for (const v of [maxTicks, windowMin, stallMin]) if (typeof v === "string") return usage(v);
  const budget = parseBudgetRemaining(input.budgetRemaining);
  if (typeof budget === "string") return usage(budget);

  const packRaw = input.maxPackBytes === undefined ? "" : String(input.maxPackBytes).trim();
  if (job !== "review" && packRaw) return usage("--max-pack-bytes only applies to --job review");
  if (job !== "review" && input.includeReviewed) {
    return usage("--include-reviewed only applies to --job review");
  }

  // Model roles (ADR 2026-11-16): the tick job reads roles.worker and the
  // active plan's worker_backend / worker_model when no flag is given. The
  // review job reads roles.reviewer the same way (flag > config > auto) and
  // refuses the identical model. The dispatch job keeps the flag or `auto`.
  let backendRequest = input.backend.trim() || "auto";
  let model = input.model?.trim() || undefined;
  const rolesNotes: string[] = [];
  if (job === "tick") {
    const ctx = await loadRolesContext(root, true);
    if (!ctx.ok) return usage(ctx.error);
    const worker = resolveWorkerRole({
      flagBackend: input.backend,
      flagModel: input.model,
      plan: ctx.plan,
      roles: ctx.roles,
      defaultBackend: "auto",
    });
    backendRequest = worker.backend;
    model = worker.model;
    rolesNotes.push(...worker.warnings.map((w) => `roles: ${w}`));
    rolesNotes.push(
      `roles: worker ${worker.backend} (${worker.backendSource}), model ${
        worker.model ? `${worker.model} (${worker.modelSource})` : "backend default"
      }`,
    );
  } else if (job === "review") {
    const ctx = await loadRolesContext(root, false);
    if (!ctx.ok) return usage(ctx.error);
    const review = resolveReviewJobRole({
      flagBackend: input.backend,
      flagModel: input.model,
      roles: ctx.roles,
    });
    if (review.refusal) return usage(review.refusal);
    backendRequest = review.backend;
    model = review.model;
    if (review.warning) rolesNotes.push(`roles: ${review.warning}`);
    if (review.backendSource === "config" || review.modelSource === "config") {
      rolesNotes.push(
        `roles: reviewer ${review.backend} (${review.backendSource}), model ${
          review.model ? `${review.model} (${review.modelSource})` : "backend default"
        }`,
      );
    }
  }

  const detected = await detectAgentBackend(backendRequest, input.whichFn);
  if (!detected.ok) return usage(detected.message);
  let maxPackBytes: number | undefined;
  if (job === "review") {
    if (!(REVIEW_BACKENDS as readonly string[]).includes(detected.id)) {
      return usage(reviewBackendMessage(detected.id));
    }
    const parsed = parseReviewPackMaxBytes(packRaw, detected.id);
    if (typeof parsed === "string") return usage(parsed);
    maxPackBytes = parsed;
  }

  // Lines are buffered until preflight is done, so the log file never makes
  // the tree look dirty on a repository whose ignore rules miss it. The
  // loop-logs dir (with its self-ignoring `.gitignore`) is made before the
  // preflight instead: that also hides logs an earlier fire left untracked.
  const statePaths = runnerStatePaths(root, env);
  await ensureLoopLogsDir(statePaths).catch(() => undefined);
  const redactions = gateExitRedactions(env);
  const red = (text: string) => redactSecrets(text, redactions);
  const buffered: string[] = [];
  let logPath: string | null = null;
  // One chain keeps log writes in order.
  let logChain: Promise<void> = Promise.resolve();
  const toLog = (text: string) => {
    if (!logPath) {
      buffered.push(text);
      return;
    }
    const file = logPath;
    logChain = logChain.then(() => appendFile(file, text, "utf8").catch(() => undefined));
  };
  const say = (line: string) => {
    const text = `${red(`countdown: ${line}`)}\n`;
    write(text);
    toLog(text);
  };
  const openLog = async () => {
    await ensureLoopLogsDir(statePaths);
    const file = path.join(statePaths.loopLogsDir, `countdown-${gateExitStamp(now)}.log`);
    await appendFile(file, buffered.join(""), "utf8");
    buffered.length = 0;
    logPath = file;
  };

  const jobLabel =
    job === "tick" ? "run-plan" : job === "review" ? `run ${REVIEW_PACK_SLASH}` : `run ${slash}`;
  say(`fire ${gateExitStamp(now)}: job ${job} (${jobLabel}) on ${detected.id}`);
  for (const note of rolesNotes) say(note);
  // A run-plan tick (the tick job, or `--job dispatch --slash run-plan`,
  // which aliases it): its plan is resolved before the child can move it.
  const runsTick = job === "tick" || (job === "dispatch" && classifySlash(slash) === "run-plan");
  const planPath = runsTick ? await resolveActivePlanPath(root).catch(() => null) : null;
  const plan = planPath ? path.basename(planPath) : null;
  const ledger = { job, backend: detected.id, model: model ?? null };
  // The budget is checked before the fetch: a refused fire touches nothing.
  if (budget !== null) {
    const refusal = budgetRefusal({
      remaining: budget,
      capUsd: claudeRunCaps(env).caps.maxBudgetUsd,
      ticks: job === "review" ? 1 : (maxTicks as number),
    });
    if (refusal !== null) {
      say(`refused: ${refusal} (exit ${COUNTDOWN_EXIT.pending})`);
      await openLog().catch(() => undefined);
      return {
        exitCode: COUNTDOWN_EXIT.pending,
        reason: refusal,
        plan,
        ...ledger,
        ...(logPath ? { logPath } : {}),
      };
    }
    say(`budget: ${usd(budget)} remaining`);
  }
  const preflight = await countdownPreflight({ root, env, exec, now, log: say });
  if (!preflight.ok) {
    say(`refused: ${preflight.reason} (exit ${preflight.exitCode})`);
    await openLog().catch(() => undefined);
    return {
      exitCode: preflight.exitCode,
      reason: `refused: ${preflight.reason}`,
      plan,
      ...ledger,
      ...(logPath ? { logPath } : {}),
    };
  }
  await openLog();
  const capLines = [CLAUDE_MAX_TURNS_ENV, CLAUDE_MAX_BUDGET_USD_ENV]
    .filter((k) => env[k])
    .map((k) => `${k}=${env[k]}`);
  const sizeCap =
    job === "review"
      ? `pack ceiling ${maxPackBytes} bytes${input.includeReviewed ? ", including branches already reviewed" : ""}`
      : `max ticks ${maxTicks}`;
  say(
    `caps: window ${windowMin} min, stall ${stallMin} min, ${sizeCap}${capLines.length ? `, ${capLines.join(", ")}` : ""}`,
  );

  const args = countdownChildArgs({
    job: job as CountdownJob,
    slash,
    backend: detected.id,
    maxTicks: maxTicks as number,
    ...(model ? { model } : {}),
    ...(maxPackBytes !== undefined ? { maxPackBytes } : {}),
    ...(job === "review" && input.includeReviewed ? { includeReviewed: true } : {}),
  });
  say(`starting: agent-kit ${args.join(" ")}`);
  // This fire's result-line nonce (see createCostWatcher).
  const nonce = randomBytes(16).toString("hex");
  const handle = (input.spawnJob ?? defaultSpawnJob)(args, {
    cwd: root,
    env: { ...env, [RESULT_NONCE_STDIN_ENV]: "1" },
    resultNonce: nonce,
  });
  const forward = (signal: NodeJS.Signals) => handle.kill(signal);
  const onSigint = () => forward("SIGINT");
  const onSigterm = () => forward("SIGTERM");
  if (input.forwardSignals) {
    process.on("SIGINT", onSigint);
    process.on("SIGTERM", onSigterm);
  }
  // Line-buffered redaction: a secret split across two output chunks is
  // still elided whole (per-chunk redaction would miss it).
  const jobOut = new RedactingStreamBuffer(redactions);
  // Only a `run-plan` tick prints the agent-stop line; other jobs' output
  // (the review pack derives from untrusted diff content) is never read for
  // it. Cost is read from every job, but only from result lines carrying this
  // fire's nonce (see createCostWatcher): text the agent, a tool or the
  // repository prints cannot change it. The nonce is stripped before the
  // output is echoed or logged, so no later session can read it.
  const stopWatch = runsTick ? createAgentStopWatcher() : null;
  const noProgressWatch = runsTick ? createNoProgressWatcher() : null;
  const costWatch = createCostWatcher(nonce);
  const hideNonce = createNonceStripper(nonce);
  const emitJob = (out: string, last = false) => {
    if (out) {
      stopWatch?.push(out);
      noProgressWatch?.push(out);
      costWatch.push(out);
    }
    const shown = hideNonce.push(out) + (last ? hideNonce.flush() : "");
    if (!shown) return;
    write(shown);
    toLog(shown);
  };
  let end: SuperviseResult;
  try {
    end = await superviseJob(handle, {
      windowMs: (windowMin as number) * 60_000,
      stallMs: (stallMin as number) * 60_000,
      killGraceMs: input.killGraceMs ?? COUNTDOWN_KILL_GRACE_MS,
      onData: (text) => emitJob(jobOut.push(text)),
      onCircuitsDead: (cause) =>
        say(
          cause === "window"
            ? `Circuit's Dead: the ${windowMin} min window is over; stopping the job (SIGTERM, then SIGKILL)`
            : `Circuit's Dead: no stream event for ${stallMin} min; stopping the job (SIGTERM, then SIGKILL)`,
        ),
    });
  } finally {
    if (input.forwardSignals) {
      process.off("SIGINT", onSigint);
      process.off("SIGTERM", onSigterm);
    }
    emitJob(jobOut.flush(), true);
  }

  const after = await readGateExitMarker(root);
  const pendingAfter = after.kind === "ok" ? after.marker.pending.length : preflight.pendingBefore;
  const pendingGrew = pendingAfter > preflight.pendingBefore;

  // An agent stop is "needs operator" unless the plan is exhausted. The
  // pending count decides when the plan is readable: a reason such as "no
  // implementable to-dos" with to-dos left is exactly the operator case.
  // Only an unreadable plan falls back on the reason text.
  const stopReason = stopWatch?.reason() ?? null;
  const planRaw = planPath ? await readPlan(planPath).catch(() => null) : null;
  const todosLeft = planRaw === null ? null : countPendingTodos(planRaw);
  const todo = planRaw === null ? null : inProgressTodo(planRaw);
  const planExhausted =
    stopReason !== null &&
    (todosLeft === null ? isPlanExhaustedReason(stopReason) : todosLeft === 0);
  const exitCode = countdownExitCode({
    code: end.code,
    circuitsDead: end.circuitsDead,
    pendingGrew,
    needsOperator: stopReason !== null && !planExhausted,
  });

  // A tick that printed `continue` and changed nothing exits 1 from run-plan
  // (agent-kit-dev#1654); its line names the cause. The exit code alone
  // decides Circuit's Dead, the line only the wording.
  const noProgress = end.code === 1 && noProgressWatch?.seen() === true;
  // The child lands its own gate stops and failures (`--land-on-gate`); a
  // killed or crashed child that left no entry is landed here, so Circuit's
  // Dead is never swallowed.
  const deadReason = end.circuitsDead
    ? `Circuit's Dead: ${end.circuitsDead === "window" ? `window of ${windowMin} min exceeded` : `no stream event for ${stallMin} min`}`
    : noProgress
      ? `Circuit's Dead: ${NO_PROGRESS_REASON} (job exited with code 1)`
      : `Circuit's Dead: job exited with ${end.code === null ? `signal ${end.signal ?? "unknown"}` : `code ${end.code}`}`;
  if (exitCode === COUNTDOWN_EXIT.circuitsDead && !pendingGrew) {
    const reason = deadReason;
    const outcome: GateExitOutcome = {
      trigger: "failure",
      exitCode,
      reason,
      command: `countdown --job ${job}${job === "dispatch" ? ` --slash ${slash}` : ""}`,
      backend: detected.id,
      ...(logPath ? { logPath } : {}),
    };
    try {
      await (input.land ?? landGateExit)({ root, outcome, env, log: (line) => say(line) });
    } catch (err) {
      say(`gate-exit: landing failed: ${String(err)}`);
    }
  }
  const meaning =
    exitCode === 0
      ? stopReason !== null
        ? "completed; plan exhausted"
        : "completed"
      : exitCode === COUNTDOWN_EXIT.pending
        ? job === "review" && end.code === 0
          ? "review findings landed; gate exit pending"
          : "gate reached; gate exit pending"
        : exitCode === COUNTDOWN_EXIT.needsOperator
          ? "needs operator; the agent requested a stop"
          : "Circuit's Dead";
  say(`exit ${exitCode} (${meaning})`);
  await logChain;
  const reason =
    exitCode === COUNTDOWN_EXIT.needsOperator
      ? `agent requested stop: ${stopReason ?? ""}`
      : exitCode === COUNTDOWN_EXIT.circuitsDead
        ? deadReason
        : exitCode === 0 && stopReason !== null
          ? `plan exhausted: ${stopReason}`
          : meaning;
  return {
    exitCode,
    reason,
    plan,
    todo,
    ...ledger,
    cost: costWatch.cost(),
    ...(logPath ? { logPath } : {}),
  };
}

export const countdownCommand = defineCommand({
  meta: {
    name: "countdown",
    description:
      "Countdown: one-shot launcher for a cron/systemd timer. Runs one headless job (tick, dispatch or review) with --no-hitl --land-on-gate; refused while a gate exit is pending or when --budget-remaining does not cover it. Exit 0 done, 2 gate, findings or budget pending, 3 Circuit's Dead (failed, stalled, or a tick that reported continue without progress), 5 the agent requested a stop (needs operator). Each fire appends one line to .cursor/context/cost-ledger.ndjson (cost_usd null when the model could not be priced; cost_usd_reported keeps the reported figure); the last stdout line is AGENT_KIT_RESULT {json}. Never git-prod.",
  },
  args: {
    cwd: {
      type: "string",
      description: "Project root (default: current directory)",
      default: process.cwd(),
    },
    job: {
      type: "string",
      description:
        "tick (one run-plan tick, default) | dispatch (agent-kit run --slash <name>) | review (review-only pass over a bounded diff pack of unmerged branches; findings land as a gate exit)",
      default: "tick",
    },
    slash: {
      type: "string",
      description: "For --job dispatch: the L0 slash to run (git-prod and kit-prod are refused)",
      default: "",
    },
    backend: {
      type: "string",
      description: `Agent backend (${listDetectBackendIds().join(" | ")}; default: auto; the tick job reads plan worker_backend and config roles.worker first, the review job config roles.reviewer)`,
      default: "",
    },
    model: {
      type: "string",
      description: "Optional model id passed to the agent backend",
      default: "",
    },
    "max-ticks": {
      type: "string",
      description: `Maximum ticks for this fire (default: ${COUNTDOWN_DEFAULT_MAX_TICKS})`,
      default: String(COUNTDOWN_DEFAULT_MAX_TICKS),
    },
    "max-pack-bytes": {
      type: "string",
      description: `For --job review: diff pack ceiling in bytes (default: ${REVIEW_PACK_DEFAULT_MAX_BYTES}; a branch whose section does not fit is listed as not reviewed, never cut)`,
      default: "",
    },
    "include-reviewed": {
      type: "boolean",
      description:
        "For --job review: also review branches whose tip is unchanged since the last completed review",
      default: false,
    },
    "window-min": {
      type: "string",
      description: `Wall-clock cap in minutes; past it the job is stopped as Circuit's Dead (default: ${COUNTDOWN_DEFAULT_WINDOW_MIN})`,
      default: String(COUNTDOWN_DEFAULT_WINDOW_MIN),
    },
    "stall-min": {
      type: "string",
      description: `Minutes with no stream event before the job is stopped as Circuit's Dead (default: ${COUNTDOWN_DEFAULT_STALL_MIN})`,
      default: String(COUNTDOWN_DEFAULT_STALL_MIN),
    },
    "budget-remaining": {
      type: "string",
      description: `USD left in your budget (for example computed from .cursor/context/cost-ledger.ndjson). Refuses the fire with exit 2 when it is <= 0, or below ${CLAUDE_MAX_BUDGET_USD_ENV} times the ticks of this fire when that env is set; not a number (or empty) is a usage error`,
    },
  },
  async run({ args }) {
    const result = await executeCountdown({
      cwd: String(args.cwd),
      job: String(args.job),
      slash: String(args.slash ?? ""),
      backend: String(args.backend),
      ...(args.model ? { model: String(args.model) } : {}),
      maxTicks: String(args["max-ticks"]),
      ...(args["max-pack-bytes"] ? { maxPackBytes: String(args["max-pack-bytes"]) } : {}),
      ...(args["include-reviewed"] ? { includeReviewed: true } : {}),
      windowMin: String(args["window-min"]),
      stallMin: String(args["stall-min"]),
      ...(args["budget-remaining"] !== undefined
        ? { budgetRemaining: String(args["budget-remaining"]) }
        : {}),
      forwardSignals: true,
    });
    if (result.error) logger.error(result.error);
    process.exitCode = result.exitCode;
  },
});
