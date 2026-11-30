/**
 * Per-fire result-line nonce. `agent-kit countdown` reads the job's spend
 * back from the `✦ result ...` lines its child prints, and the child's output
 * also carries text the agent, its tools and the repository control. To tell
 * the renderer's own result lines from printed copies, Countdown makes a
 * random nonce for each fire and hands it to the child on stdin (never in the
 * environment or argv, which the agent's shell could read through the child's
 * process). The child's terminal renderer writes it in front of every result
 * line it renders from a real `result` event; Countdown counts only lines that
 * carry it and removes it before echoing or logging the output, so it never
 * reaches a file or a later session.
 */

import { readSync } from "node:fs";
import { isatty } from "node:tty";

/**
 * Set (to `1`) by Countdown on its child: read the nonce from stdin at
 * startup. Not a secret; the CLI removes it from its environment once read,
 * so nothing the child starts inherits it.
 */
export const RESULT_NONCE_STDIN_ENV = "AGENT_KIT_RESULT_NONCE_STDIN";

const NONCE_RE = /^[0-9a-f]{32,128}$/;
const READ_MAX_BYTES = 256;
/** Countdown writes the nonce before the child starts; past this, read none. */
const READ_DEADLINE_MS = 5000;

let processNonce: string | undefined;

/** Read stdin up to the first newline (or EOF), at most READ_MAX_BYTES. */
function readStdinLine(): string {
  const buf = Buffer.alloc(READ_MAX_BYTES);
  let len = 0;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + READ_DEADLINE_MS;
  while (len < READ_MAX_BYTES) {
    let n: number;
    try {
      n = readSync(0, buf, len, READ_MAX_BYTES - len, null);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EAGAIN" && Date.now() < deadline) {
        Atomics.wait(wait, 0, 0, 5);
        continue;
      }
      break;
    }
    if (n === 0) break;
    len += n;
    if (buf.subarray(0, len).includes(10)) break;
  }
  return buf.subarray(0, len).toString("utf8").split("\n")[0] ?? "";
}

/**
 * Take this process's result nonce. Called once at CLI startup: when
 * {@link RESULT_NONCE_STDIN_ENV} is set it deletes the flag and reads one
 * line from stdin (skipped when stdin is a terminal). A value that is not a
 * hex nonce is ignored. Returns the nonce, or undefined.
 */
export function takeResultNonce(
  opts: { env?: NodeJS.ProcessEnv; read?: () => string; stdinIsTTY?: boolean } = {},
): string | undefined {
  const env = opts.env ?? process.env;
  const flagged = env[RESULT_NONCE_STDIN_ENV] !== undefined;
  delete env[RESULT_NONCE_STDIN_ENV];
  processNonce = undefined;
  if (!flagged) return undefined;
  if (opts.read === undefined && (opts.stdinIsTTY ?? isatty(0))) return undefined;
  let line = "";
  try {
    line = (opts.read ?? readStdinLine)().trim();
  } catch {
    return undefined;
  }
  processNonce = NONCE_RE.test(line) ? line : undefined;
  return processNonce;
}

/** The nonce {@link takeResultNonce} read, if any. */
export function resultNonce(): string | undefined {
  return processNonce;
}

/**
 * Streaming removal of `nonce` from text that arrives in arbitrary chunks:
 * every occurrence is removed, and a tail that could be the start of one is
 * held until the next push or `flush()`.
 */
export function createNonceStripper(nonce: string): {
  push(text: string): string;
  flush(): string;
} {
  let held = "";
  return {
    push(text) {
      let joined = held + text;
      // Removing one occurrence can join two halves into another.
      while (joined.includes(nonce)) joined = joined.split(nonce).join("");
      held = "";
      for (let k = Math.min(nonce.length - 1, joined.length); k > 0; k--) {
        if (nonce.startsWith(joined.slice(joined.length - k))) {
          held = joined.slice(joined.length - k);
          return joined.slice(0, joined.length - k);
        }
      }
      return joined;
    },
    flush() {
      const rest = held;
      held = "";
      return rest;
    },
  };
}
