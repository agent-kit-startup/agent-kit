/**
 * Driver mode (`agent-kit run-plan --events ndjson`): the machine-readable
 * seam an app (a desktop app, a CI script, any client without a TTY) uses to
 * drive the headless runner over pipes.
 *
 * - stdout carries only NDJSON events, one JSON object per line, each with
 *   `v` (protocol major) and `type`. Human-oriented lines go out as `log`
 *   events; nothing else is written to stdout while the mode is on.
 * - stdin carries the app's answers, one JSON object per line. The only
 *   answers are `hitl_reply` (to the open gate) and `stop`; from 1.5.0
 *   `stop_after_tick` is read at any time and ends the run at the next
 *   tick boundary (never mid-tick, never with an invented answer).
 *
 * No second tick dialect (ADR 2026-08-13, 2026-09-19): events wrap the same
 * four sentinels verbatim (`tick_start.prompt` is TICK_PROMPT,
 * `hitl_gate.line` is the `HITL_GATE:` line, the child's own replay of the
 * `HITL_REPLY:` stamp arrives as an `agent_event`, `tick_end.result` is the
 * `LOOP_TICK_RESULT:` line). A reply is resolved by the same
 * `resolveOperatorAnswer` as the terminal path, so the stamp written to the
 * child is byte-identical. Never a default answer: a reply whose `askId` is
 * not the open gate, a line that is not JSON, or EOF stops the run (exit 4).
 *
 * Node built-ins only (thin-deps ADRs 2026-08-27, 2026-09-05).
 * Contract doc: docs/driver-events-protocol.md.
 */

import { createInterface } from "node:readline";
import { StringDecoder } from "node:string_decoder";
import {
  type AnswerReader,
  formatHitlGateLine,
  type HitlGate,
  type HitlReplyStamp,
  type HitlStop,
  type RawAnswer,
} from "./hitl-relay.js";
import type { StreamSink } from "./stream-render.js";
import type { DriverUsage } from "./token-usage.js";

export type { DriverUsage } from "./token-usage.js";

/** Protocol major carried by every event as `v`. Bumped only on a breaking change. */
export const DRIVER_PROTOCOL_MAJOR = 1;
/** Full protocol version announced in `run_start` (SemVer; minor = additive fields/events). */
export const DRIVER_PROTOCOL_VERSION = "1.6.0";
/** The only `--events` value accepted today. */
export const DRIVER_EVENTS_FORMATS = ["ndjson"] as const;
export type DriverEventsFormat = (typeof DRIVER_EVENTS_FORMATS)[number];

/** Longest inbound line accepted before it is treated as a protocol error. */
const INBOUND_MAX_CHARS = 64 * 1024;
/** A held partial child line longer than this is dropped (the tick log keeps it). */
const AGENT_PENDING_MAX_CHARS = 4 * 1024 * 1024;

export interface DriverTickSentinel {
  kind: "continue" | "stop" | "missing";
  reason?: string;
  /** The verbatim `LOOP_TICK_RESULT:` line, or null when the tick printed none. */
  line: string | null;
}

/** CLI command a driver run belongs to (`run_start.command`, 1.2.0). */
export type DriverCommand = "run-plan" | "run-plan-all";

/** Gate replies and the stop record as `tick_end` (and, for `run-plan-all`, `run_end`) carry them. */
export type DriverReplies = Pick<HitlReplyStamp, "askId" | "reply" | "label" | "line" | "at">[];
export type DriverStop = Pick<HitlStop, "askId" | "cause" | "message" | "exitCode"> | null;

/**
 * `queue_state` fields (1.2.0): read-only projection of the HANDOFF Run queue
 * / Queue cursor / Queue status fields (plan-state.ts `readRunQueueState`).
 * The CLI never advances the cursor; `status` is the word the file says
 * (`running`, `held`, `stopped`, ...).
 */
export interface DriverQueueState {
  /** 0-based index into the Run queue, or null when the cursor names no queued plan. */
  cursor: number | null;
  /** Plans in the Run queue (0 = no queue). */
  total: number;
  /** Plan basename named by the cursor, or null. */
  current: string | null;
  /** First word of the Queue status field, or null. */
  status: string | null;
}

/** Outbound events (stdout). Every event also carries `v` and `ts`. */
export type DriverEvent =
  | {
      type: "run_start";
      protocol: string;
      /** 1.2.0: `run-plan` (tick loop) or `run-plan-all` (one queue session). */
      command: DriverCommand;
      backend: string;
      /** Active plan basename; null for `run-plan-all` (the queue names its plans). */
      plan: string | null;
      /** Pending to-dos of the plan; null for `run-plan-all`. */
      pending: number | null;
      /** Tick budget; null for `run-plan-all` (one session, no ticks). */
      maxTicks: number | null;
      hitl: "driver" | "off";
      /** `run-plan-all` only (1.2.0): the queue at run start (same fields as `queue_state`). */
      queue?: DriverQueueState;
    }
  | ({ type: "queue_state" } & DriverQueueState)
  | {
      type: "tick_start";
      tick: number;
      maxTicks: number;
      pending: number;
      log: string;
      prompt: string;
      /** Backend running this tick (1.1.0; changes only under `--on-limit`). */
      backend: string;
    }
  | { type: "agent_event"; tick: number; event: Record<string, unknown> }
  | { type: "agent_text"; tick: number; text: string }
  | {
      type: "hitl_gate";
      tick: number;
      askId: string;
      labels: string[];
      detection: HitlGate["detection"];
      line: string;
      /**
       * 1.4.0: tokens the backend reported for the tick's session up to this
       * gate (same shape as `tick_end.usage`), or null when it reported none.
       */
      usage: DriverUsage | null;
    }
  | {
      type: "tick_end";
      tick: number;
      /** Backend that ran this tick (1.1.0). */
      backend: string;
      /** Vendor usage-limit stop seen in this tick, or null (1.1.0). */
      limit: { source: "rate_limit_event" | "result" | "stderr"; detail: string } | null;
      exitCode: number;
      pendingBefore: number;
      pendingAfter: number | null;
      result: DriverTickSentinel | null;
      replies: DriverReplies;
      stop: DriverStop;
      /** 1.3.0: tokens the backend reported for this tick (token-usage.ts), or null when it reported none. */
      usage: DriverUsage | null;
    }
  | {
      /**
       * 1.6.0: the `local` backend is starting a stopped model before the
       * tick's agent runs (`starting`, `loading` every few seconds, then
       * `ready` or `failed`). Between `tick_start` and the first `agent_event`.
       */
      type: "model_loading";
      tick: number;
      backend: string;
      /** Kit model id (`omarchy:<recipe>`). */
      model: string;
      phase: "starting" | "loading" | "ready" | "failed";
      elapsedMs: number;
      /** Failure reason on `failed`. */
      detail?: string;
    }
  | { type: "log"; level: "info" | "warn" | "error"; message: string }
  | {
      type: "run_end";
      exitCode: number;
      ticks: number;
      pending: number | null;
      reason: string;
      planExhausted: boolean;
      /** `run-plan-all` only (1.2.0): the session's gate replies (run-plan has them on `tick_end`). */
      replies?: DriverReplies;
      /** `run-plan-all` only (1.2.0): the gate stop that ended the session, or null. */
      stop?: DriverStop;
      /** 1.3.0: tokens the backend reported for the whole run (sum of the ticks), or null when none. */
      usage: DriverUsage | null;
    };

export type DriverEventType = DriverEvent["type"];

/** All outbound event types, in the order a run can emit them (contract test pin). */
export const DRIVER_EVENT_TYPES: readonly DriverEventType[] = [
  "run_start",
  "queue_state",
  "tick_start",
  "agent_event",
  "agent_text",
  "hitl_gate",
  "tick_end",
  "model_loading",
  "log",
  "run_end",
];

/** One NDJSON line for an event (`v` and `ts` first, so a client can switch on them cheaply). */
export function formatDriverEvent(event: DriverEvent, now: () => Date = () => new Date()): string {
  return `${JSON.stringify({ v: DRIVER_PROTOCOL_MAJOR, ts: now().toISOString(), ...event })}\n`;
}

export interface DriverEmitter {
  emit(event: DriverEvent): void;
}

/** Emitter over a writer (default: process.stdout). Write failures are swallowed: the run decides its exit. */
export function createDriverEmitter(
  write: (text: string) => void = (text) => {
    process.stdout.write(text);
  },
  now?: () => Date,
): DriverEmitter {
  return {
    emit(event) {
      try {
        write(formatDriverEvent(event, now));
      } catch {
        // A closed pipe on the app side is not a reason to crash the run.
      }
    },
  };
}

/** Map a relay record onto the event fields (`tick_end`, `run_end`). */
export function driverReplies(replies: readonly HitlReplyStamp[] | undefined): DriverReplies {
  return (replies ?? []).map(({ askId, reply, label, line, at }) => ({
    askId,
    reply,
    label,
    line,
    at,
  }));
}

export function driverStop(stop: HitlStop | undefined): DriverStop {
  return stop
    ? { askId: stop.askId, cause: stop.cause, message: stop.message, exitCode: stop.exitCode }
    : null;
}

/**
 * `run_end.reason` prefix of a run that ended at a tick boundary on
 * `stop_after_tick` (1.5.0). An app keys its "stopped by request" state on
 * this prefix, not on the exit code (which is 0: a clean end, like the tick
 * budget or the `loop.stop` file).
 */
export const STOPPED_BY_REQUEST_REASON = "stopped by request";

/** Inbound messages (stdin). */
export type DriverInbound =
  | { type: "hitl_reply"; askId: string; reply: number | string; source?: "policy" }
  | { type: "stop"; reason?: string }
  | { type: "stop_after_tick"; reason?: string };

export type DriverInboundParse =
  | { ok: true; message: DriverInbound }
  | { ok: false; error: string };

/**
 * Parse one inbound line. `hitl_reply.reply` is a 1-based number, an exact
 * label, or free text (sent to the agent as `operator reply other`), the same
 * three shapes the terminal accepts. An empty string is not a reply.
 * `source: "policy"` (1.4.0) marks a pre-answer from an operator setting;
 * `"operator"` or no `source` is the operator's own choice. The relay checks
 * a policy reply against `PREANSWERABLE_GATES` (hitl-relay.ts).
 * `stop_after_tick` (1.5.0) asks for the run to end at the next tick
 * boundary; its optional `reason` is the app's own note, never relayed.
 */
export function parseDriverInbound(line: string): DriverInboundParse {
  const text = line.trim();
  if (text.length > INBOUND_MAX_CHARS) return { ok: false, error: "line too long" };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "not JSON" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "not a JSON object" };
  }
  const msg = value as {
    v?: unknown;
    type?: unknown;
    askId?: unknown;
    reply?: unknown;
    reason?: unknown;
    source?: unknown;
  };
  if (msg.v !== undefined && msg.v !== DRIVER_PROTOCOL_MAJOR) {
    return { ok: false, error: `unsupported protocol v${String(msg.v)}` };
  }
  if (msg.type === "stop" || msg.type === "stop_after_tick") {
    return {
      ok: true,
      message: {
        type: msg.type,
        ...(typeof msg.reason === "string" ? { reason: msg.reason } : {}),
      },
    };
  }
  if (msg.type !== "hitl_reply")
    return { ok: false, error: `unknown type ${JSON.stringify(msg.type)}` };
  if (typeof msg.askId !== "string" || !/^[a-z0-9-]+$/.test(msg.askId)) {
    return { ok: false, error: "hitl_reply.askId must be a kebab-case string" };
  }
  if (msg.source !== undefined && msg.source !== "operator" && msg.source !== "policy") {
    return { ok: false, error: 'hitl_reply.source must be "operator" or "policy"' };
  }
  const source = msg.source === "policy" ? { source: "policy" as const } : {};
  if (typeof msg.reply === "number") {
    if (!Number.isInteger(msg.reply) || msg.reply < 1) {
      return { ok: false, error: "hitl_reply.reply number must be a positive integer" };
    }
    return {
      ok: true,
      message: { type: "hitl_reply", askId: msg.askId, reply: msg.reply, ...source },
    };
  }
  if (typeof msg.reply === "string" && msg.reply.trim() && !/[\r\n]/.test(msg.reply)) {
    return {
      ok: true,
      message: { type: "hitl_reply", askId: msg.askId, reply: msg.reply.trim(), ...source },
    };
  }
  return { ok: false, error: "hitl_reply.reply must be a number or a one-line non-empty string" };
}

/**
 * Map one inbound message to the raw answer for `gate`. A reply to another
 * gate is a protocol error, never re-routed; `stop` is the app's
 * skip/cancel, and so is a `stop_after_tick` that reaches an open gate (the
 * tick cannot end without an answer the kit will not invent). The reply
 * text goes through `resolveOperatorAnswer` downstream exactly like a typed
 * line.
 */
export function inboundToRawAnswer(gate: HitlGate, parsed: DriverInboundParse): RawAnswer {
  if (!parsed.ok) return { kind: "stop", cause: "protocol error", detail: parsed.error };
  const message = parsed.message;
  if (message.type === "stop") return { kind: "stop", cause: "driver stop" };
  if (message.type === "stop_after_tick") {
    return { kind: "stop", cause: "driver stop", detail: "stop_after_tick at an open gate" };
  }
  if (message.askId !== gate.askId) {
    return {
      kind: "stop",
      cause: "protocol error",
      detail: `reply for ${message.askId} while gate ${gate.askId} is open`,
    };
  }
  return message.source === "policy"
    ? { kind: "line", text: String(message.reply), source: "policy" }
    : { kind: "line", text: String(message.reply) };
}

export interface DriverAnswerReaderOptions {
  /** Where answers come from (default: process.stdin). */
  input?: NodeJS.ReadableStream;
  emitter: DriverEmitter;
  /** Current tick number, stamped on the `hitl_gate` event. */
  tick: () => number;
  /**
   * 1.5.0: called once when a `stop_after_tick` arrives while no gate is
   * open (the loop polls `stopRequested()` at the tick boundary; a runner
   * without tick boundaries, `run-plan-all`, uses this to say so).
   */
  onStopRequested?: (reason: string | undefined) => void;
}

export interface DriverAnswerReader {
  read: AnswerReader;
  /**
   * 1.5.0: true once a `stop_after_tick` arrived outside a gate. The loop
   * ends the run at the next tick boundary; a gate that opens first is not
   * offered (`read` returns a `driver stop` without emitting `hitl_gate`).
   */
  stopRequested(): boolean;
  /** Release stdin (call once at run end). */
  close(): void;
}

/**
 * Answer reader for driver mode. One `node:readline` interface lives for the
 * whole run, open from the start (stdin is a pipe: a per-gate interface
 * would lose buffered lines, and a `stop_after_tick` must be seen while a
 * tick runs). At each gate it emits `hitl_gate` and takes the next inbound
 * line. Lines that arrive while no gate is open are queued and checked
 * against the gate that is open when they are read (a stale reply is a
 * protocol error), except `stop_after_tick` (1.5.0), which is recorded at
 * once as a stop request instead of being queued. Stream end is EOF: the
 * run stops with no default.
 */
export function createDriverAnswerReader(opts: DriverAnswerReaderOptions): DriverAnswerReader {
  const input = opts.input ?? process.stdin;
  const queue: string[] = [];
  let ended = false;
  let stopRequested = false;
  let waiter: ((line: string | null) => void) | null = null;
  let rl: ReturnType<typeof createInterface> | null = null;

  const ensure = () => {
    if (rl) return;
    rl = createInterface({ input, terminal: false, crlfDelay: Number.POSITIVE_INFINITY });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      if (waiter) {
        const w = waiter;
        waiter = null;
        w(line);
        return;
      }
      const parsed = parseDriverInbound(line);
      if (parsed.ok && parsed.message.type === "stop_after_tick") {
        if (!stopRequested) {
          stopRequested = true;
          opts.onStopRequested?.(parsed.message.reason);
        }
        return;
      }
      queue.push(line);
    });
    rl.on("close", () => {
      ended = true;
      if (waiter) {
        const w = waiter;
        waiter = null;
        w(null);
      }
    });
  };

  const nextLine = (signal?: AbortSignal): Promise<string | null> =>
    new Promise((resolve) => {
      const queued = queue.shift();
      if (queued !== undefined) {
        resolve(queued);
        return;
      }
      if (ended) {
        resolve(null);
        return;
      }
      const onAbort = () => {
        if (waiter === settle) waiter = null;
        resolve(null);
      };
      const settle = (line: string | null) => {
        signal?.removeEventListener("abort", onAbort);
        resolve(line);
      };
      if (signal?.aborted) {
        resolve(null);
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      waiter = settle;
    });

  ensure();

  return {
    read: async (gate, readOpts) => {
      ensure();
      if (stopRequested) {
        // The operator already asked to stop and the tick cannot end
        // without an answer the kit will not invent: the gate is not
        // offered, the tick ends here as the same stop as `{"type":"stop"}`.
        return { kind: "stop", cause: "driver stop", detail: "stop_after_tick before the gate" };
      }
      // Wait before announcing: a line the app writes in reaction to the
      // event can land synchronously, and it must be read as this gate's
      // answer (a `stop_after_tick` included), not as a stop request.
      const pending = nextLine(readOpts.signal);
      opts.emitter.emit({
        type: "hitl_gate",
        tick: opts.tick(),
        askId: gate.askId,
        labels: [...gate.labels],
        detection: gate.detection,
        line: formatHitlGateLine(gate),
        usage: readOpts.usage ?? null,
      });
      const line = await pending;
      if (line === null) return { kind: "eof" };
      return inboundToRawAnswer(gate, parseDriverInbound(line));
    },
    stopRequested: () => stopRequested,
    close: () => {
      const r = rl;
      rl = null;
      r?.close();
      if (typeof (input as NodeJS.ReadStream).pause === "function") {
        (input as NodeJS.ReadStream).pause();
      }
    },
  };
}

/**
 * Terminal side of the backend tee in driver mode: every complete child line
 * (already redacted by `RedactingStreamBuffer`, the only text this sink
 * sees) becomes one `agent_event` envelope when it is a JSON object, else one
 * `agent_text`. The envelope keeps the child's own `type` from colliding
 * with the driver's. The tick log still receives the raw bytes.
 */
export class DriverAgentSink implements StreamSink {
  private pending = "";
  private dropped = false;
  private readonly decoder = new StringDecoder("utf8");

  constructor(
    private readonly emitter: DriverEmitter,
    private readonly tick: number,
  ) {}

  feed(chunk: string | Buffer): void {
    try {
      const text = typeof chunk === "string" ? chunk : this.decoder.write(chunk);
      if (!text) return;
      const lines = (this.pending + text).split("\n");
      this.pending = lines.pop() ?? "";
      for (const line of lines) {
        if (this.dropped) {
          this.dropped = false;
          continue;
        }
        this.take(line);
      }
      if (this.pending.length > AGENT_PENDING_MAX_CHARS) {
        this.pending = "";
        this.dropped = true;
      }
    } catch {
      // Never propagate into the tee: the log has the bytes.
    }
  }

  end(): void {
    try {
      const rest = this.pending + this.decoder.end();
      this.pending = "";
      if (rest && !this.dropped) this.take(rest);
      this.dropped = false;
    } catch {
      // Same contract as feed().
    }
  }

  private take(raw: string): void {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) return;
    const trimmed = line.trim();
    if (trimmed.startsWith("{")) {
      try {
        const event = JSON.parse(trimmed) as unknown;
        if (typeof event === "object" && event !== null && !Array.isArray(event)) {
          this.emitter.emit({
            type: "agent_event",
            tick: this.tick,
            event: event as Record<string, unknown>,
          });
          return;
        }
      } catch {
        // Not JSON: forwarded as text below.
      }
    }
    this.emitter.emit({ type: "agent_text", tick: this.tick, text: line });
  }
}
