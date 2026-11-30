/**
 * Driver mode for a dispatched L0 session (`agent-kit run-plan-all --events
 * ndjson`, driver protocol 1.5.0). The queue runner is one headless agent
 * session running the L0 command, not a tick loop: the events are
 * `run_start`, `agent_event` / `agent_text`, `hitl_gate`, `log` and
 * `run_end` (no `tick_start` / `tick_end`; `tick` is always 1). Answers,
 * stops and exit codes are the `run-plan` ones: the same answer reader, the
 * same agent sink, the same relay (`policy: "driver"`). A `stop_after_tick`
 * (1.5.0) has no tick boundary here: it is logged, and the session ends at
 * its next gate as a `driver stop` (the gate is not offered).
 *
 * No second tick dialect: the session runs the unchanged L0 prompt; the
 * driver only transports events and replies. Contract doc:
 * docs/driver-events-protocol.md ("Queue runner").
 *
 * The session holds the queue owner lease (queue-lease.ts): a second
 * dispatcher on the same repository is refused with a setup failure (exit 1,
 * reason in `log` and `run_end`), and SIGTERM / SIGHUP reach the agent child
 * before this process exits.
 */

import type { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { HANDOFF_REL } from "../utils/kit-paths.js";
import type { BackendId, BackendRunResult, VersionFn } from "./backends.js";
import type { WhichFn } from "./detect.js";
import { detectAgentBackend } from "./detect.js";
import {
  buildDispatchPrompt,
  ensureDispatchLogPath,
  readCommandFile,
  runHeadlessDispatch,
} from "./dispatch.js";
import {
  createDriverAnswerReader,
  createDriverEmitter,
  DRIVER_PROTOCOL_VERSION,
  DriverAgentSink,
  type DriverCommand,
  type DriverEmitter,
  type DriverQueueState,
  driverReplies,
  driverStop,
} from "./driver-events.js";
import { classifyGateExit, landGateExit } from "./gate-exit.js";
import { formatHitlSummary, hitlExitCode } from "./hitl-relay.js";
import { readRunQueueState } from "./plan-state.js";
import {
  acquireQueueLease,
  forwardTermination,
  gateCheckIn,
  QUEUE_LEASE_INTERRUPT_WAIT_MS,
  QUEUE_LEASE_SESSION_ENV,
  type QueueLeaseEnv,
  type QueueLeaseHandle,
} from "./queue-lease.js";
import type { DriverRunOptions } from "./run-loop.js";

/** The one session of a dispatched driver run carries this tick number on its events. */
export const DISPATCH_DRIVER_TICK = 1;

/** How often the queue runner re-reads HANDOFF for `queue_state` changes. */
export const QUEUE_STATE_POLL_MS = 1000;

/**
 * `queue_state` fields from HANDOFF text: the same read-only projection as
 * Mission Control's Queue card (`readRunQueueState`). No queue (not yet
 * confirmed, or no HANDOFF) is all-null with `total: 0`.
 */
export function projectQueueState(handoff: string): DriverQueueState {
  const { queue, cursor, current, status } = readRunQueueState(handoff);
  if (queue.length === 0) return { cursor: null, total: 0, current: null, status: null };
  return { cursor, total: queue.length, current, status };
}

/** Raw HANDOFF text, or `null` when the file is missing or unreadable. */
export async function readHandoffText(root: string): Promise<string | null> {
  try {
    return await readFile(path.join(root, HANDOFF_REL), "utf8");
  } catch {
    return null;
  }
}

/** Reads HANDOFF; a missing or unreadable file is "no queue". */
export async function readQueueState(root: string): Promise<DriverQueueState> {
  return projectQueueState((await readHandoffText(root)) ?? "");
}

/**
 * Emits `queue_state` once at start and then whenever the projection
 * changes (polled: the agent edits HANDOFF in place or by rename, which
 * `fs.watch` does not report reliably). `flush()` re-reads once more so the
 * agent's last HANDOFF write before exit is not lost to the poll timing.
 *
 * Torn reads: an agent that rewrites HANDOFF in place truncates it first, so
 * a poll can land on an empty or half-written file. An existing but blank
 * HANDOFF is skipped (a missing file is still "no queue"), and a polled
 * change is emitted only once two consecutive polls agree on it, so a
 * partial write never reaches the driver. A state that lives for less than
 * one poll is coalesced away. `flush()` runs after the session exited (no
 * writer left), so its read is emitted without the confirmation poll.
 */
export function createQueueStateWatcher(opts: {
  root: string;
  emitter: DriverEmitter;
  initial: DriverQueueState;
  pollMs?: number;
  /** Test seam: raw HANDOFF reader (`null` = missing); default {@link readHandoffText}. */
  read?: () => Promise<string | null>;
}): { flush(): Promise<void>; stop(): void } {
  const read = opts.read ?? (() => readHandoffText(opts.root));
  let last = JSON.stringify(opts.initial);
  let pending: string | null = null;
  let busy: Promise<void> | null = null;
  let stopped = false;
  const emit = (next: DriverQueueState, key: string) => {
    last = key;
    pending = null;
    opts.emitter.emit({ type: "queue_state", ...next });
  };
  /** Projection of one read, or `null` for a blank (mid-rewrite) HANDOFF. */
  const sample = async (): Promise<{ next: DriverQueueState; key: string } | null> => {
    const text = await read();
    if (text !== null && text.trim() === "") return null;
    const next = projectQueueState(text ?? "");
    return { next, key: JSON.stringify(next) };
  };
  const check = async () => {
    const got = await sample();
    if (!got || stopped) return;
    if (got.key === last) {
      pending = null;
      return;
    }
    if (got.key !== pending) {
      pending = got.key;
      return;
    }
    emit(got.next, got.key);
  };
  const tick = () => {
    if (busy) return busy;
    busy = check().finally(() => {
      busy = null;
    });
    return busy;
  };
  opts.emitter.emit({ type: "queue_state", ...opts.initial });
  const timer = setInterval(() => {
    void tick();
  }, opts.pollMs ?? QUEUE_STATE_POLL_MS);
  timer.unref?.();
  return {
    flush: async () => {
      if (busy) await busy;
      const got = await sample();
      if (!got || stopped || got.key === last) return;
      emit(got.next, got.key);
    },
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}

export interface DispatchDriverOptions {
  root: string;
  /** The dispatched slash; only `run-plan-all` has a driver mode today. */
  slash: Extract<DriverCommand, "run-plan-all">;
  /** Requested backend (`auto` or an id); resolved like `agent-kit run`. */
  backend: string;
  model?: string;
  /** Extra child env (model roles: the claude subworker model); claude only. */
  env?: NodeJS.ProcessEnv;
  dryRun: boolean;
  noHitl?: boolean;
  landOnGate?: boolean;
  events: DriverRunOptions;
  whichFn?: WhichFn;
  /** Test seams passed through to the dispatch. */
  spawnFn?: typeof spawn;
  versionFn?: VersionFn;
  /** Test seam: HANDOFF poll interval for `queue_state` (default {@link QUEUE_STATE_POLL_MS}). */
  queuePollMs?: number;
  /** `--note`: operator resolution text appended to the prompt (no event carries it). */
  note?: string;
  /** Test seam: queue lease clock, liveness and host (queue-lease.ts). */
  lease?: QueueLeaseEnv;
}

/**
 * Land a dispatched session's gate stop or failure on a `gate-exit/<stamp>`
 * branch (`--land-on-gate`). Never changes the exit code, never answers the gate.
 */
export async function landDispatchOutcome(opts: {
  root: string;
  slash: string;
  backendId: BackendId;
  logPath: string;
  exitCode: number;
  result: BackendRunResult;
  log: (line: string) => void;
}): Promise<void> {
  const { result } = opts;
  const stop = result.hitl?.stop;
  const trigger = classifyGateExit({ stop, failed: opts.exitCode !== 0 });
  if (!trigger) return;
  const summary =
    result.lastResult?.resultText.trim() ||
    result.lastResult?.assistantTexts.at(-1)?.trim() ||
    undefined;
  try {
    await landGateExit({
      root: opts.root,
      outcome: {
        trigger,
        exitCode: opts.exitCode,
        reason: stop?.message ?? `${opts.backendId} exited with code ${opts.exitCode}`,
        command: `run ${opts.slash}`,
        backend: opts.backendId,
        logPath: opts.logPath,
        ...(stop ? { askId: stop.askId } : {}),
        ...(summary ? { summary } : {}),
        ...(result.lastResult
          ? {
              gateText: [result.lastResult.resultText, ...result.lastResult.assistantTexts].join(
                "\n",
              ),
            }
          : {}),
      },
      log: opts.log,
    });
  } catch (err) {
    opts.log(`gate-exit: landing failed: ${String(err)}`);
  }
}

/**
 * Run one dispatched L0 session in driver mode. stdout carries only NDJSON
 * events; every human line is a `log` event; the gate prompt text goes to
 * `writeErr`. Returns the run's exit code (0, 1 setup, 4 unanswered gate,
 * the agent's own non-zero code, 130 on SIGINT).
 */
export async function runDispatchDriver(opts: DispatchDriverOptions): Promise<number> {
  const root = path.resolve(opts.root);
  const emitter = createDriverEmitter(opts.events.write, opts.events.now);
  const say = (message: string, level: "info" | "warn" | "error" = "info") =>
    emitter.emit({ type: "log", level, message });
  const reader = createDriverAnswerReader({
    input: opts.events.input,
    emitter,
    tick: () => DISPATCH_DRIVER_TICK,
    onStopRequested: () =>
      say(
        `stop_after_tick received: ${opts.slash} has no tick boundary, so the session runs on until its next gate, which is not offered (the run ends there, exit 4). Send {"type":"stop"} at a gate or terminate the process to end it sooner.`,
        "warn",
      ),
  });
  const writeErr =
    opts.events.writeErr ??
    ((text: string) => {
      process.stderr.write(text);
    });
  let ticks = 0;
  let queue: ReturnType<typeof createQueueStateWatcher> | null = null;
  const finish = async (
    exitCode: number,
    reason: string,
    result?: BackendRunResult,
  ): Promise<number> => {
    if (queue) {
      await queue.flush();
      queue.stop();
    }
    emitter.emit({
      type: "run_end",
      exitCode,
      ticks,
      pending: null,
      reason,
      planExhausted: false,
      replies: driverReplies(result?.hitl?.replies),
      stop: driverStop(result?.hitl?.stop),
      usage: result?.usage?.total() ?? null,
    });
    reader.close();
    return exitCode;
  };

  const detected = await detectAgentBackend(opts.backend, opts.whichFn);
  if (!detected.ok) {
    say(detected.message, "error");
    return finish(1, detected.message);
  }
  const file = await readCommandFile(root, opts.slash);
  if (!file.ok) {
    say(file.message, "error");
    return finish(1, file.message);
  }
  const prompt = buildDispatchPrompt(file.body, opts.note);

  const initialQueue = await readQueueState(root);
  emitter.emit({
    type: "run_start",
    protocol: DRIVER_PROTOCOL_VERSION,
    command: opts.slash,
    backend: detected.id,
    plan: null,
    pending: null,
    maxTicks: null,
    hitl: opts.noHitl ? "off" : "driver",
    queue: initialQueue,
  });
  queue = createQueueStateWatcher({
    root,
    emitter,
    initial: initialQueue,
    pollMs: opts.queuePollMs,
  });
  say(`Dispatch: ${opts.slash} via ${detected.id}`);
  say(`Command file: ${path.relative(root, file.path)}`);

  if (opts.dryRun) {
    say("--dry-run: no agent will be started. Prompt:");
    say(prompt);
    return finish(0, "dry-run");
  }

  const logPath = await ensureDispatchLogPath(root);
  say(`Log: ${path.relative(root, logPath)}`);

  const acquired = acquireQueueLease(root, {
    ...opts.lease,
    onLost: (by) =>
      say(
        `Queue lease lost: ${by ? `session ${by.session} (pid ${by.dispatcher.pid})` : "the lease file"} replaced this session's lease. Another /run-plan-all may be writing this queue.`,
        "warn",
      ),
  });
  if (!acquired.ok) {
    say(acquired.message, "error");
    return finish(1, acquired.message);
  }
  const lease: QueueLeaseHandle = acquired.handle;
  if (lease.takeover) {
    say(
      `Queue lease: took over a stale lease (${lease.takeover.reason}); the takeover is logged in HANDOFF.`,
      "warn",
    );
  }
  const previousSession = process.env[QUEUE_LEASE_SESSION_ENV];
  process.env[QUEUE_LEASE_SESSION_ENV] = lease.session;
  const interrupted = (reason: string) => {
    queue?.stop();
    // Release only once the agent is gone: a lease left with a live agent
    // makes the next dispatcher name the orphan instead of racing it.
    lease.releaseAfterAgent(QUEUE_LEASE_INTERRUPT_WAIT_MS);
    emitter.emit({
      type: "run_end",
      exitCode: 130,
      ticks,
      pending: null,
      reason,
      planExhausted: false,
      usage: null,
    });
    process.exit(130);
  };
  const onSigInt = () => interrupted("interrupted (SIGINT)");
  process.on("SIGINT", onSigInt);
  const offTermination = forwardTermination(
    () => lease.agent(),
    (signal) => interrupted(`interrupted (${signal})`),
  );
  try {
    ticks = DISPATCH_DRIVER_TICK;
    let result: BackendRunResult;
    try {
      result = await runHeadlessDispatch({
        backendId: detected.id,
        bin: detected.bin,
        workspace: root,
        prompt,
        model: opts.model,
        logPath,
        ...(opts.env ? { env: opts.env } : {}),
        spawnFn: opts.spawnFn,
        versionFn: opts.versionFn,
        log: (line) => say(line),
        render: new DriverAgentSink(emitter, DISPATCH_DRIVER_TICK),
        hitl: {
          policy: opts.noHitl ? "off" : "driver",
          readAnswer: reader.read,
          write: writeErr,
          checkIn: gateCheckIn(root, () => lease.session, opts.lease),
        },
        onSpawn: (info) => lease.setAgent(info.pid),
        onProgress: (p) =>
          emitter.emit({
            type: "model_loading",
            tick: DISPATCH_DRIVER_TICK,
            backend: detected.id,
            model: p.model,
            phase: p.phase,
            elapsedMs: p.elapsedMs,
            ...(p.detail ? { detail: p.detail } : {}),
          }),
      });
    } catch (err) {
      say(String(err), "error");
      return finish(1, `${opts.slash} failed to start: ${String(err)}`);
    }
    for (const line of formatHitlSummary(result.hitl)) say(line);
    const exitCode = hitlExitCode(result.exitCode, result.hitl);
    if (opts.landOnGate) {
      await landDispatchOutcome({
        root,
        slash: opts.slash,
        backendId: detected.id,
        logPath,
        exitCode,
        result,
        log: (line) => say(line, "warn"),
      });
    }
    const stop = result.hitl?.stop;
    const reason = stop
      ? stop.message
      : exitCode === 0
        ? "session ended"
        : `${detected.id} exited with code ${exitCode}`;
    return finish(exitCode, reason, result);
  } finally {
    process.off("SIGINT", onSigInt);
    offTermination();
    lease.release();
    if (previousSession === undefined) delete process.env[QUEUE_LEASE_SESSION_ENV];
    else process.env[QUEUE_LEASE_SESSION_ENV] = previousSession;
  }
}
