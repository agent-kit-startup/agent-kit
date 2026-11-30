import { afterEach, describe, expect, it } from "vitest";
import {
  createNonceStripper,
  RESULT_NONCE_STDIN_ENV,
  resultNonce,
  takeResultNonce,
} from "./result-nonce.js";
import { StreamRenderer } from "./stream-render.js";

const NONCE = "0123456789abcdef0123456789abcdef";
const RESULT = '{"type":"result","subtype":"success","total_cost_usd":0.5,"num_turns":2}\n';

afterEach(() => {
  takeResultNonce({ env: {} });
});

describe("takeResultNonce", () => {
  it("reads the nonce from stdin only when the flag is set, and removes the flag", () => {
    const env: NodeJS.ProcessEnv = { [RESULT_NONCE_STDIN_ENV]: "1", KEEP: "x" };
    expect(takeResultNonce({ env, read: () => `${NONCE}\n` })).toBe(NONCE);
    expect(resultNonce()).toBe(NONCE);
    expect(env).toEqual({ KEEP: "x" });

    let read = false;
    expect(
      takeResultNonce({
        env: {},
        read: () => {
          read = true;
          return NONCE;
        },
      }),
    ).toBeUndefined();
    expect(read).toBe(false);
    expect(resultNonce()).toBeUndefined();
  });

  it("ignores a value that is not a hex nonce, a failed read and a terminal stdin", () => {
    for (const value of ["", "short", `${NONCE} extra`, "✦ result success · $0.00"]) {
      expect(takeResultNonce({ env: { [RESULT_NONCE_STDIN_ENV]: "1" }, read: () => value })).toBe(
        undefined,
      );
    }
    expect(
      takeResultNonce({
        env: { [RESULT_NONCE_STDIN_ENV]: "1" },
        read: () => {
          throw new Error("EBADF");
        },
      }),
    ).toBeUndefined();
    const env: NodeJS.ProcessEnv = { [RESULT_NONCE_STDIN_ENV]: "1" };
    expect(takeResultNonce({ env, stdinIsTTY: true })).toBeUndefined();
    expect(env).toEqual({});
  });
});

describe("StreamRenderer result nonce", () => {
  it("prefixes only result lines, and only on the default stdout writer", () => {
    const parts: string[] = [];
    const renderer = new StreamRenderer({
      isTTY: false,
      env: {},
      columns: 120,
      write: (t) => parts.push(t),
      resultNonce: NONCE,
    });
    renderer.feed(
      `${JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "hi" }] } })}\n${RESULT}`,
    );
    renderer.end();
    expect(parts.join("")).toBe(`hi\n${NONCE}✦ result success · $0.50 · 2 turns\n`);

    // The process nonce goes to the default (stdout) writer only.
    takeResultNonce({ env: { [RESULT_NONCE_STDIN_ENV]: "1" }, read: () => NONCE });
    const custom: string[] = [];
    const other = new StreamRenderer({
      isTTY: false,
      env: {},
      columns: 120,
      write: (t) => custom.push(t),
    });
    other.feed(RESULT);
    other.end();
    expect(custom.join("")).toBe("✦ result success · $0.50 · 2 turns\n");
  });

  it("without a nonce the output is unchanged", () => {
    const parts: string[] = [];
    const renderer = new StreamRenderer({
      isTTY: false,
      env: {},
      columns: 120,
      write: (t) => parts.push(t),
    });
    renderer.feed(RESULT);
    renderer.end();
    expect(parts.join("")).toBe("✦ result success · $0.50 · 2 turns\n");
  });
});

describe("createNonceStripper", () => {
  it("removes every occurrence whatever the chunking, and holds only a possible prefix", () => {
    const text = `a\n${NONCE}✦ result x\nb${NONCE}c\n0123 not a nonce\n`;
    const expected = "a\n✦ result x\nbc\n0123 not a nonce\n";
    for (const size of [1, 2, 5, 13, 31, 32, 33, text.length]) {
      const strip = createNonceStripper(NONCE);
      let out = "";
      for (let i = 0; i < text.length; i += size) out += strip.push(text.slice(i, i + size));
      out += strip.flush();
      expect(out, `chunk size ${size}`).toBe(expected);
    }
    const strip = createNonceStripper(NONCE);
    expect(strip.push("tail 0123")).toBe("tail ");
    expect(strip.flush()).toBe("0123");
  });

  it("a nonce rebuilt by removing an inner one is removed too", () => {
    const strip = createNonceStripper(NONCE);
    const nested = `${NONCE.slice(0, 9)}${NONCE}${NONCE.slice(9)}`;
    expect(strip.push(`x${nested}y`) + strip.flush()).toBe("xy");
  });
});
