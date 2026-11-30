/**
 * Terminal renderer for a headless agent stream. It consumes the text a
 * backend tee emits (complete lines after redaction), rebuilds line
 * boundaries itself, and writes readable status lines instead of raw NDJSON:
 * assistant text, tool calls, tool results, hooks, rate limits and the final
 * result. The tick log still receives every byte; only the terminal echo
 * changes. Color follows the visual-kit gate (TTY only; off under NO_COLOR,
 * NODE_DISABLE_COLORS, FORCE_COLOR=0, CI); plain mode prints the same lines
 * without ANSI. A line that is not JSON prints nothing.
 */

import { StringDecoder } from "node:string_decoder";
import { trueColor } from "kolorist";
import {
  HELMET_ACCENT,
  LABEL_MUTED,
  SPACE_MARKS,
  STATUS_ERR,
  STATUS_OK,
  STATUS_WARN,
  shouldUseWelcomeColor,
  withKoloristColor,
} from "../welcome/visual-kit.js";
import { resultNonce } from "./result-nonce.js";
import { oneLine, parseStreamLine, type StreamEvent } from "./stream-events.js";

/** Sink for the terminal side of a backend tee. */
export interface StreamSink {
  feed(text: string | Buffer): void;
  end(): void;
}

export interface StreamRendererOptions {
  /** Terminal writer (default: process.stdout.write at call time). */
  write?: (text: string) => void;
  /** Whether stdout is a TTY (default: process.stdout.isTTY). */
  isTTY?: boolean;
  /** Environment for the color gate (default: process.env). */
  env?: NodeJS.ProcessEnv;
  /** Terminal width for one-line summaries (default: process.stdout.columns or 80). */
  columns?: number;
  /**
   * Written in front of every result line rendered from a real `result`
   * event (see result-nonce.ts). Default: the nonce this process took at
   * startup, and only when `write` is the default stdout writer, which is
   * what `agent-kit countdown` reads; a custom writer gets none.
   */
  resultNonce?: string;
}

/** A held partial line longer than this is discarded unrendered (the log keeps it). */
const PENDING_MAX_CHARS = 4 * 1024 * 1024;
const MIN_COLUMNS = 40;

function paint(hex: string, text: string, color: boolean): string {
  if (!color) return text;
  return withKoloristColor(() =>
    trueColor(
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16),
    )(text),
  );
}

function truncate(text: string, width: number): string {
  if (text.length <= width) return text;
  return `${text.slice(0, Math.max(1, width - 1))}…`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return `${minutes}m ${rest}s`;
}

function formatCost(usd: number): string {
  return `$${usd.toFixed(usd < 0.1 ? 4 : 2)}`;
}

type ResultEvent = Extract<StreamEvent, { kind: "result" }>;

/**
 * Start of a rendered result line. `agent-kit countdown` reads these lines
 * back, but only those {@link StreamRenderer} prefixed with the fire's nonce
 * (result-nonce.ts): assistant text is printed verbatim, so the same text can
 * appear in any other line.
 */
export const RESULT_LINE_HEAD = `${SPACE_MARKS.star} result `;
/**
 * Marks the cost of a later result event in the same stream: claude's
 * `total_cost_usd` is the session's running total, so it replaces the stream's
 * earlier cost instead of adding to it.
 */
export const RESULT_COST_SESSION_TOTAL = "session total";
/**
 * Stands where the `$N` cost would be when claude could not price the
 * session's model (`costBasis: "unknown"`); its reported figure follows in
 * parentheses, so a reader never takes it for a priced cost.
 */
export const RESULT_COST_UNKNOWN = "cost unknown";

/**
 * The uncolored text of a result line. `sessionTotal` is set by the renderer
 * on every costed result after the first one of its stream. Countdown parses
 * this text with {@link parseResultLine}, so both sides share this format.
 */
export function formatResultLine(
  event: ResultEvent,
  opts: { sessionTotal?: boolean } = {},
): string {
  const parts = [`${RESULT_LINE_HEAD}${event.status}`];
  const total = opts.sessionTotal ? ` ${RESULT_COST_SESSION_TOTAL}` : "";
  if (event.costBasis === "unknown") {
    parts.push(
      event.reportedCostUsd === undefined
        ? RESULT_COST_UNKNOWN
        : `${RESULT_COST_UNKNOWN} (claude reported ${formatCost(event.reportedCostUsd)}${total})`,
    );
  } else if (event.costUsd !== undefined) {
    parts.push(`${formatCost(event.costUsd)}${total}`);
  }
  if (event.durationMs !== undefined) parts.push(formatDuration(event.durationMs));
  else if (event.apiMs !== undefined) parts.push(`${formatDuration(event.apiMs)} api`);
  if (event.turns !== undefined) {
    parts.push(`${event.turns} turn${event.turns === 1 ? "" : "s"}`);
  }
  return parts.join(` ${SPACE_MARKS.tick} `);
}

/** A result line read back: the printed cost (rounded as printed), or null when it had none. */
export interface RenderedResult {
  status: string;
  /** The priced cost; null when the line had none or its cost is unknown. */
  costUsd: number | null;
  /**
   * `unknown` when the line says `cost unknown` (claude could not price the
   * model), else null. Its figure is then in `reportedUsd` only.
   */
  costBasis: "unknown" | null;
  /** The figure the backend reported, priced or not (null when the line had none). */
  reportedUsd: number | null;
  /** The figure is the session's running total (replaces the stream's previous one). */
  sessionTotal: boolean;
}

const ESC = String.fromCharCode(27);
const ANSI_RE = new RegExp(`${ESC}\\[[0-9;]*m`, "g");
const USD_RE = "\\$(\\d+(?:\\.\\d+)?)";
const RESULT_LINE_RE = new RegExp(
  `^${RESULT_LINE_HEAD}(\\S+)(?: ${SPACE_MARKS.tick} (?:${USD_RE}( ${RESULT_COST_SESSION_TOTAL})?|(${RESULT_COST_UNKNOWN})(?: \\(claude reported ${USD_RE}( ${RESULT_COST_SESSION_TOTAL})?\\))?))?(?: ${SPACE_MARKS.tick} .*)?$`,
);

/**
 * Parse a {@link formatResultLine} line (color codes and a trailing CR are
 * ignored), or null when the line is not one. Anchored on the whole line: a
 * result line quoted inside other text never matches.
 */
export function parseResultLine(line: string): RenderedResult | null {
  const m = RESULT_LINE_RE.exec(line.replace(ANSI_RE, "").replace(/\r$/, ""));
  if (!m) return null;
  const usd = (raw: string | undefined): number | null => {
    const value = raw === undefined ? null : Number(raw);
    return value !== null && Number.isFinite(value) ? value : null;
  };
  if (m[4] !== undefined) {
    const reportedUsd = usd(m[5]);
    return {
      status: m[1] ?? "",
      costUsd: null,
      costBasis: "unknown",
      reportedUsd,
      sessionTotal: reportedUsd !== null && m[6] !== undefined,
    };
  }
  const costUsd = usd(m[2]);
  return {
    status: m[1] ?? "",
    costUsd,
    costBasis: null,
    reportedUsd: costUsd,
    sessionTotal: costUsd !== null && m[3] !== undefined,
  };
}

/**
 * Render one parsed event as a terminal line (without trailing newline), or
 * null when the event prints nothing. Assistant text is returned verbatim.
 */
export function renderStreamEvent(
  event: StreamEvent,
  opts: { color: boolean; columns: number; sessionTotal?: boolean },
): string | null {
  const width = Math.max(MIN_COLUMNS, opts.columns);
  const color = opts.color;
  switch (event.kind) {
    case "text":
      return event.text;
    case "tool_use": {
      const head = `${SPACE_MARKS.diamond} ${event.name}`;
      const summary = truncate(event.summary, width - head.length - 3);
      return paint(HELMET_ACCENT, summary ? `${head} ${SPACE_MARKS.tick} ${summary}` : head, color);
    }
    case "tool_result": {
      const label = event.ok ? "ok" : "error";
      const head = `  ${SPACE_MARKS.tick} ${label}`;
      const line = truncate(oneLine(event.line), width - head.length - 3);
      const text = line ? `${head} ${SPACE_MARKS.tick} ${line}` : head;
      return paint(event.ok ? LABEL_MUTED : STATUS_ERR, text, color);
    }
    case "result":
      return paint(
        event.ok ? STATUS_OK : STATUS_ERR,
        formatResultLine(event, { sessionTotal: opts.sessionTotal === true }),
        color,
      );
    case "hook": {
      const detail = event.detail ? ` (${event.detail})` : "";
      return paint(
        LABEL_MUTED,
        truncate(`${SPACE_MARKS.tick} hook ${event.name} ${event.phase}${detail}`, width),
        color,
      );
    }
    case "rate_limit":
      return paint(
        event.severe ? STATUS_ERR : STATUS_WARN,
        truncate(`! rate limit ${SPACE_MARKS.tick} ${event.line}`, width),
        color,
      );
    case "prompt":
      return paint(
        LABEL_MUTED,
        `${SPACE_MARKS.tick} prompt sent ${SPACE_MARKS.tick} ${event.chars} chars`,
        color,
      );
    case "hitl_reply":
      return paint(HELMET_ACCENT, truncate(`↩ ${event.line}`, width), color);
    default:
      return null;
  }
}

/**
 * Line-boundary renderer. `feed` accepts any chunking (the redacting buffer
 * emits batches of complete lines and, past its hold limit, partial lines);
 * complete lines are rendered as they close and the trailing partial line is
 * held until the next feed or `end()`. Rendering errors never propagate.
 */
export class StreamRenderer implements StreamSink {
  private pending = "";
  private dropped = false;
  private textOpen = false;
  /** A costed result was already rendered: later costs are the session's running total. */
  private costSeen = false;
  private readonly decoder = new StringDecoder("utf8");
  private readonly write: (text: string) => void;
  private readonly color: boolean;
  private readonly columns: number;
  private readonly nonce: string;

  constructor(opts: StreamRendererOptions = {}) {
    this.nonce = opts.resultNonce ?? (opts.write === undefined ? (resultNonce() ?? "") : "");
    this.write = opts.write ?? ((text) => process.stdout.write(text));
    this.color = shouldUseWelcomeColor({
      stdoutIsTTY: opts.isTTY ?? Boolean(process.stdout.isTTY),
      env: opts.env,
    });
    this.columns = opts.columns ?? process.stdout.columns ?? 80;
  }

  feed(chunk: string | Buffer): void {
    try {
      const text = typeof chunk === "string" ? chunk : this.decoder.write(chunk);
      if (!text) return;
      const combined = this.pending + text;
      const lines = combined.split("\n");
      this.pending = lines.pop() ?? "";
      for (const line of lines) {
        if (this.dropped) {
          this.dropped = false;
          continue;
        }
        this.renderLine(line);
      }
      if (this.pending.length > PENDING_MAX_CHARS) {
        this.pending = "";
        this.dropped = true;
      }
    } catch {
      // A rendering failure must not reach the tee; the log has the bytes.
    }
  }

  end(): void {
    try {
      const rest = this.pending + this.decoder.end();
      this.pending = "";
      if (rest && !this.dropped) this.renderLine(rest);
      this.dropped = false;
      this.closeText();
    } catch {
      // Same contract as feed(): never propagate.
    }
  }

  private renderLine(line: string): void {
    for (const event of parseStreamLine(line)) {
      // An unpriced figure is a running total too: it marks later ones.
      const costed =
        event.kind === "result" &&
        (event.costUsd !== undefined || event.reportedCostUsd !== undefined);
      const rendered = renderStreamEvent(event, {
        color: this.color,
        columns: this.columns,
        sessionTotal: costed && this.costSeen,
      });
      if (costed) this.costSeen = true;
      if (rendered === null) continue;
      if (event.kind === "text") {
        this.write(rendered);
        this.textOpen = !rendered.endsWith("\n");
        continue;
      }
      this.closeText();
      // Only here does a line come from a real `result` event: the nonce
      // marks it for countdown, which ignores result lines without it.
      this.write(`${event.kind === "result" ? this.nonce : ""}${rendered}\n`);
    }
  }

  private closeText(): void {
    if (!this.textOpen) return;
    this.textOpen = false;
    this.write("\n");
  }
}

/** Renderer bound to the process terminal (stdout TTY probe, process.env). */
export function createStreamRenderer(opts: StreamRendererOptions = {}): StreamRenderer {
  return new StreamRenderer(opts);
}
