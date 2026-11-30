#!/usr/bin/env node
// Fake `pi --mode rpc` for the local backend tests. Reads rpc `prompt`
// commands on stdin (one JSON object per line), answers each with a
// `response`, then emits the session events the backend translates
// (`agent_start`, `message_end` user/assistant, `tool_execution_end`,
// `agent_settled`). Exits 0 when stdin ends. Not a real agent; no network.
// Scenario via FAKE_PI_MODE:
//   gate (default)  first turn ends at `HITL_GATE: demo | Alpha | Beta`; the
//                   next prompt is answered `received: <prompt>` + LOOP_TICK_RESULT
//   tick            first turn ends with `LOOP_TICK_RESULT: continue`
//   error           the model turn ends with stopReason `error`
//   refuse          the prompt command is rejected (success: false)
// FAKE_PI_TRACE=<file> appends one JSON line per run: argv, env flags, agent dir and prompts.
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const mode = process.env.FAKE_PI_MODE ?? "gate";
const out = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const prompts = [];
const usage = { input: 100, output: 20, cacheRead: 50, cacheWrite: 0, totalTokens: 170 };

const GATE = "Pick one.\n\nHITL_GATE: demo | Alpha | Beta\n1. Alpha\n2. Beta";

function assistant(text, extra = {}) {
  return {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "private reasoning" },
      { type: "text", text },
    ],
    provider: "fake",
    model: "fake",
    usage,
    stopReason: "stop",
    ...extra,
  };
}

function turn(message) {
  out({ type: "agent_start" });
  out({ type: "turn_start" });
  out({
    type: "message_end",
    message: { role: "user", content: [{ type: "text", text: message }] },
  });
  if (mode === "error") {
    out({
      type: "message_end",
      message: assistant("", { stopReason: "error", errorMessage: "connection refused (fake)" }),
    });
  } else if (prompts.length === 1) {
    out({
      type: "message_end",
      message: {
        ...assistant("Looking."),
        content: [{ type: "toolCall", id: "call-1", name: "bash", arguments: { command: "ls" } }],
        stopReason: "toolUse",
      },
    });
    out({
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "bash",
      result: { content: [{ type: "text", text: "NOTES.md" }] },
      isError: false,
    });
    out({
      type: "message_end",
      message: assistant(mode === "tick" ? "Done.\n\nLOOP_TICK_RESULT: continue" : GATE),
    });
  } else {
    out({
      type: "message_end",
      message: assistant(`received: ${message}\n\nLOOP_TICK_RESULT: continue`),
    });
  }
  out({ type: "agent_end", messages: [], willRetry: false });
  out({ type: "agent_settled", aborted: false });
}

let buf = "";
process.stdin.on("data", (chunk) => {
  buf += chunk;
  for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const cmd = JSON.parse(line);
    if (cmd.type !== "prompt") continue;
    prompts.push(cmd.message);
    if (mode === "refuse") {
      out({ type: "response", command: "prompt", success: false, error: "no model" });
      continue;
    }
    out({ type: "response", command: "prompt", success: true, data: { disposition: "started" } });
    turn(cmd.message);
  }
});
process.stdin.on("end", () => {
  if (process.env.FAKE_PI_TRACE) {
    appendFileSync(
      process.env.FAKE_PI_TRACE,
      `${JSON.stringify({
        args,
        prompts,
        offline: process.env.PI_OFFLINE ?? null,
        agentDir: process.env.PI_CODING_AGENT_DIR ?? null,
        telemetry: process.env.PI_TELEMETRY ?? null,
      })}\n`,
    );
  }
  process.exit(0);
});
