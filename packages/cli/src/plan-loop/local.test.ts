import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { localRunProblem } from "../commands/run-plan.js";
import { type BackendProgress, getBackend, type HitlRunOptions } from "./backends.js";
import { detectAgentBackend, EXPLICIT_ONLY_BACKENDS, isBackendId } from "./detect.js";
import type { RawAnswer } from "./hitl-relay.js";
import {
  cleanupLocalProvider,
  createLocalBackend,
  createPiTranslator,
  findRunnableLocalModel,
  LOCAL_PLACEHOLDER_KEY,
  LOCAL_PROVIDER,
  type LocalBackendDeps,
  localPiArgs,
  parseLocalModelId,
  prepareLocalProvider,
} from "./local.js";
import type { ExecFn, LocalModel, LocalModelsReport } from "./local-models.js";
import { parseModelRoles, ROLE_CAPABILITIES } from "./model-roles.js";
import { TICK_PROMPT } from "./run-loop.js";

type SpawnFn = typeof spawn;

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const FAKE_PI = path.join(FIXTURES, "fake-pi.mjs");

const QWEN: LocalModel = {
  id: "omarchy:qwen3.8-27b-gufo",
  label: "Qwen3.8 27B",
  source: "omarchy",
  endpoint: "http://127.0.0.1:11436/v1",
  state: "running",
  runnable: true,
  contextWindow: 262144,
};
const LLAMA: LocalModel = {
  id: "ollama:llama3.1:8b",
  label: "llama3.1:8b",
  source: "ollama",
  endpoint: "http://127.0.0.1:11434/v1",
  state: "running",
  runnable: true,
};
const OVERLAY = "/home/u/.config/omarchy/agent-local/overlays/pi-qwen3.8-27b-gufo.ts";

function report(models: LocalModel[], piFound = true): LocalModelsReport {
  return { schemaVersion: 1, models, sources: [], pi: { found: piFound } };
}

/** Records every call; answers from the scripted map (`<args joined>` → result). */
function fakeExec(answers: Record<string, Array<Awaited<ReturnType<ExecFn>>>>) {
  const calls: string[][] = [];
  const execFn: ExecFn = async (_file, args) => {
    calls.push(args);
    const queue = answers[args.join(" ")];
    const next = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    return next ?? { ok: false, reason: "failed", detail: `unscripted: ${args.join(" ")}` };
  };
  return { calls, execFn };
}

const overlayOk = { ok: true as const, stdout: `${OVERLAY}\nomarchy-local\nqwen3.8-27b-gufo\n` };
const whichAll: LocalBackendDeps["whichFn"] = async (bin) => `/usr/bin/${bin}`;

function fakeSpawn(calls?: string[][]): SpawnFn {
  return ((_cmd: string, args: string[], opts: Parameters<SpawnFn>[2]) => {
    calls?.push(args);
    return spawn(process.execPath, [FAKE_PI, ...args], opts);
  }) as unknown as SpawnFn;
}

async function workspace(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "agent-kit-local-ws-"));
  await mkdir(path.join(root, ".cursor", "commands"), { recursive: true });
  await writeFile(path.join(root, ".cursor", "commands", "run-plan.md"), "# /run-plan\n");
  return root;
}

function scripted(answers: RawAnswer[]): HitlRunOptions["readAnswer"] {
  return async () => {
    const next = answers.shift();
    if (!next) throw new Error("no scripted answer left");
    return next;
  };
}

async function exists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false,
  );
}

describe("local model id (ADR 2026-11-28 point 4)", () => {
  it("accepts <source>:<id>, with colons and slashes inside the source id", () => {
    expect(parseLocalModelId("omarchy:qwen3.8-27b-gufo")).toEqual({
      ok: true,
      id: "omarchy:qwen3.8-27b-gufo",
      source: "omarchy",
      sourceId: "qwen3.8-27b-gufo",
    });
    expect(parseLocalModelId(" ollama:llama3.1:8b ")).toMatchObject({
      ok: true,
      source: "ollama",
      sourceId: "llama3.1:8b",
    });
    expect(parseLocalModelId("lmstudio:qwen/qwen3-8b")).toMatchObject({ ok: true });
  });

  it("refuses a missing, unprefixed or unknown-source id and names agent-kit models", () => {
    for (const bad of [undefined, "", "qwen3", "cloud:x", "ollama:", ":x"]) {
      const r = parseLocalModelId(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain("agent-kit models");
    }
  });

  it("refuses ids outside ROLE_MODEL_ID (spaces, @, over 128) instead of passing them to pi", () => {
    for (const bad of ["lmstudio:qwen@q4_k_m", "llamacpp:my model", `ollama:${"x".repeat(130)}`]) {
      const r = parseLocalModelId(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain("characters the kit does not pass");
    }
  });

  it("refuses an Omarchy model shared by another host (host/recipe)", () => {
    const r = parseLocalModelId("omarchy:spark/qwen3.8-27b-gufo");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("not an Omarchy recipe on this machine");
  });
});

describe("local model resolution (no fallback, point 2)", () => {
  it("an unknown id and a model that is not runnable stop with a message, never another engine", () => {
    const unknown = findRunnableLocalModel("ollama:nope", report([LLAMA]));
    expect(unknown).toMatchObject({ ok: false });
    if (!unknown.ok) {
      expect(unknown.message).toContain("listed: ollama:llama3.1:8b");
      expect(unknown.message).toContain("agent-kit models");
      expect(unknown.message).toContain("does not fall back");
    }
    const notFit = findRunnableLocalModel(
      "omarchy:inkling-2-mini-gufo",
      report([
        {
          ...QWEN,
          id: "omarchy:inkling-2-mini-gufo",
          state: "not-fit",
          runnable: false,
          reason: "Not enough memory",
        },
      ]),
    );
    expect(notFit.ok).toBe(false);
    if (!notFit.ok) expect(notFit.message).toContain("not runnable (Not enough memory)");
    expect(findRunnableLocalModel(QWEN.id, report([QWEN]))).toEqual({ ok: true, model: QWEN });
  });
});

describe("local provider setup (point 6)", () => {
  it("omarchy, running: asks `omarchy-models overlay pi <recipe>` and never starts the model", async () => {
    const { calls, execFn } = fakeExec({ "overlay pi qwen3.8-27b-gufo": [overlayOk] });
    const setup = await prepareLocalProvider(
      QWEN,
      { source: "omarchy", sourceId: "qwen3.8-27b-gufo" },
      { execFn, whichFn: whichAll },
    );
    expect(setup).toMatchObject({
      extensions: [OVERLAY],
      provider: "omarchy-local",
      model: "qwen3.8-27b-gufo",
    });
    expect(setup.agentDir).toBe(path.join(setup.tempDir ?? "", "pi-agent"));
    expect(await exists(setup.agentDir ?? "")).toBe(true);
    expect(calls).toEqual([["overlay", "pi", "qwen3.8-27b-gufo"]]);
    await cleanupLocalProvider(setup);
    expect(await exists(setup.tempDir ?? "")).toBe(false);
  });

  it("omarchy: an overlay answer that is not three lines is an error", async () => {
    const { execFn } = fakeExec({
      "overlay pi qwen3.8-27b-gufo": [{ ok: true, stdout: `${OVERLAY}\nomarchy-local\n` }],
    });
    await expect(
      prepareLocalProvider(
        QWEN,
        { source: "omarchy", sourceId: "qwen3.8-27b-gufo" },
        { execFn, whichFn: whichAll },
      ),
    ).rejects.toThrow(/did not print an extension path, a provider and a model/);
  });

  it("omarchy, stopped: starts the recipe, waits for running, reports starting → ready (injected exec)", async () => {
    const stoppedStatus = JSON.stringify({
      models: {
        "qwen3.8-27b-gufo": {
          kind: "text",
          recipe: "qwen3.8-27b-gufo",
          endpoint: QWEN.endpoint,
          unit: "activating",
          sub_state: "start",
          fits: true,
        },
      },
    });
    const runningStatus = stoppedStatus
      .replace('"activating"', '"active"')
      .replace('"start"', '"running"');
    const { calls, execFn } = fakeExec({
      "start qwen3.8-27b-gufo": [{ ok: true, stdout: "" }],
      "status --json": [
        { ok: true, stdout: stoppedStatus },
        { ok: true, stdout: runningStatus },
      ],
      "overlay pi qwen3.8-27b-gufo": [overlayOk],
    });
    let clock = 0;
    const progress: BackendProgress[] = [];
    const setup = await prepareLocalProvider(
      { ...QWEN, state: "stopped" },
      { source: "omarchy", sourceId: "qwen3.8-27b-gufo" },
      {
        execFn,
        whichFn: whichAll,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
        pollMs: 1000,
      },
      (p) => progress.push(p),
    );
    expect(setup.provider).toBe("omarchy-local");
    expect(calls.map((c) => c.join(" "))).toEqual([
      "start qwen3.8-27b-gufo",
      "status --json",
      "status --json",
      "overlay pi qwen3.8-27b-gufo",
    ]);
    expect(progress.map((p) => p.phase)).toEqual(["starting", "ready"]);
    await cleanupLocalProvider(setup);
    expect(progress[1]).toMatchObject({
      kind: "model_loading",
      model: QWEN.id,
      elapsedMs: 1000,
    });
  });

  it("omarchy, stopped: a failed start reports `failed` and stops (no fallback)", async () => {
    const { execFn } = fakeExec({
      "start qwen3.8-27b-gufo": [{ ok: false, reason: "failed", detail: "unit failed" }],
    });
    const progress: BackendProgress[] = [];
    await expect(
      prepareLocalProvider(
        { ...QWEN, state: "stopped" },
        { source: "omarchy", sourceId: "qwen3.8-27b-gufo" },
        { execFn, whichFn: whichAll },
        (p) => progress.push(p),
      ),
    ).rejects.toThrow(
      /omarchy-models start qwen3.8-27b-gufo failed: unit failed.*does not fall back/,
    );
    expect(progress.map((p) => p.phase)).toEqual(["starting", "failed"]);
    expect(progress[1]?.detail).toContain("unit failed");
  });

  it("ollama: a temporary provider extension in a kit-owned dir, placeholder key, removed by cleanup", async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "agent-kit-local-tmproot-"));
    const setup = await prepareLocalProvider(
      LLAMA,
      { source: "ollama", sourceId: "llama3.1:8b" },
      { tmpRoot },
    );
    expect(setup.provider).toBe(LOCAL_PROVIDER);
    expect(setup.model).toBe("llama3.1:8b");
    expect(setup.tempDir && path.dirname(setup.tempDir)).toBe(tmpRoot);
    const file = setup.extensions[0] ?? "";
    expect(path.dirname(file)).toBe(setup.tempDir);
    const source = await readFile(file, "utf8");
    expect(source).toContain(`pi.registerProvider("${LOCAL_PROVIDER}", config)`);
    expect(source).toContain('"baseUrl": "http://127.0.0.1:11434/v1"');
    // Parsed rather than matched as text: the placeholder is not a credential.
    const config = JSON.parse(/const config = (\{[\s\S]*?\n\});/.exec(source)?.[1] ?? "{}");
    expect(config.apiKey).toBe(LOCAL_PLACEHOLDER_KEY);
    expect(source).toContain('"id": "llama3.1:8b"');
    expect(source).toContain('"api": "openai-completions"');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(setup.tempDir ?? "")).mode & 0o777).toBe(0o700);
    await cleanupLocalProvider(setup);
    expect(await exists(setup.tempDir ?? "")).toBe(false);
  });

  it("refuses a model that is not served from loopback", async () => {
    await expect(
      prepareLocalProvider(
        { ...LLAMA, endpoint: "http://10.0.0.5:11434/v1" },
        { source: "ollama", sourceId: "llama3.1:8b" },
      ),
    ).rejects.toThrow(/not served from a loopback address/);
  });
});

describe("local pi argv (point 8)", () => {
  it("pins rpc mode, no session, offline, no extensions but the kit's, no skills/templates/project files", () => {
    expect(
      localPiArgs({ extensions: ["/tmp/x/provider.ts"], provider: "p", model: "llama3.1:8b" }),
    ).toEqual([
      "--mode",
      "rpc",
      "--no-session",
      "--offline",
      "--no-extensions",
      "--extension",
      "/tmp/x/provider.ts",
      "--no-skills",
      "--no-prompt-templates",
      "--no-approve",
      "--provider",
      "p",
      "--model",
      "llama3.1:8b",
    ]);
  });
});

describe("pi rpc translation", () => {
  const parse = (lines: string[]) => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

  it("maps a turn to init / user / assistant / tool_result / result, without thinking", () => {
    const t = createPiTranslator({ model: "omarchy:q", sessionId: "s-1" });
    const out = parse(
      [
        { type: "response", command: "prompt", success: true, data: { disposition: "started" } },
        { type: "agent_start" },
        { type: "message_end", message: { role: "user", content: [{ type: "text", text: "go" }] } },
        {
          type: "message_end",
          message: {
            role: "assistant",
            content: [
              { type: "thinking", thinking: "secret" },
              { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } },
            ],
            usage: { input: 10, output: 2, cacheRead: 5, cacheWrite: 0 },
            stopReason: "toolUse",
          },
        },
        {
          type: "tool_execution_end",
          toolCallId: "c1",
          result: { content: [{ type: "text", text: "a" }] },
          isError: false,
        },
        {
          type: "message_end",
          message: {
            role: "assistant",
            content: [{ type: "text", text: "done\nLOOP_TICK_RESULT: continue" }],
            usage: { input: 3, output: 4, cacheRead: 15, cacheWrite: 1 },
            stopReason: "stop",
          },
        },
        { type: "agent_settled", aborted: false },
      ].flatMap((e) => t(JSON.stringify(e))),
    );
    expect(out.map((e) => e.type)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
      "assistant",
      "result",
    ]);
    expect(out[0]).toMatchObject({ subtype: "init", session_id: "s-1", model: "omarchy:q" });
    expect(out[1]).toMatchObject({ isReplay: true });
    expect(JSON.stringify(out)).not.toContain("secret");
    expect(out[2]).toMatchObject({
      message: {
        content: [{ type: "tool_use", id: "c1", name: "bash", input: { command: "ls" } }],
      },
    });
    expect(out[5]).toMatchObject({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "done\nLOOP_TICK_RESULT: continue",
      usage: {
        input_tokens: 13,
        output_tokens: 6,
        cache_read_input_tokens: 20,
        cache_creation_input_tokens: 1,
      },
    });
  });

  it("a provider error, given-up retries, an aborted run or a refused prompt is an error result", () => {
    const t = createPiTranslator({ model: "m" });
    const errored = parse([
      ...t(
        JSON.stringify({
          type: "message_end",
          message: {
            role: "assistant",
            content: [],
            stopReason: "error",
            errorMessage: "ECONNREFUSED",
          },
        }),
      ),
      ...t(JSON.stringify({ type: "agent_settled", aborted: false })),
    ]);
    expect(errored.at(-1)).toMatchObject({ is_error: true, errors: ["ECONNREFUSED"] });
    const retried = parse([
      ...t(JSON.stringify({ type: "auto_retry_end", success: false, finalError: "503" })),
      ...t(JSON.stringify({ type: "agent_settled", aborted: false })),
    ]);
    expect(retried.at(-1)).toMatchObject({ is_error: true, errors: ["503"] });
    expect(parse(t(JSON.stringify({ type: "agent_settled", aborted: true }))).at(-1)).toMatchObject(
      {
        is_error: true,
      },
    );
    expect(
      parse(t(JSON.stringify({ type: "response", command: "prompt", success: false, error: "x" }))),
    ).toMatchObject([{ type: "result", is_error: true, errors: ["pi refused the prompt: x"] }]);
    expect(
      parse(
        t(
          JSON.stringify({
            type: "response",
            command: "prompt",
            success: true,
            data: { disposition: "handled" },
          }),
        ),
      ),
    ).toMatchObject([{ type: "result", is_error: true }]);
  });

  it("passes pi's non-JSON stderr lines through as text", () => {
    const t = createPiTranslator({ model: "m" });
    expect(t("Warning: something")).toEqual(["Warning: something"]);
    expect(t("   ")).toEqual([]);
  });
});

describe("local backend with the fake pi (rpc relay)", () => {
  const deps = (models: LocalModel[], piFound = true): LocalBackendDeps => ({
    discover: async () => report(models, piFound),
    whichFn: whichAll,
    execFn: fakeExec({ "overlay pi qwen3.8-27b-gufo": [overlayOk] }).execFn,
  });

  const run = async (
    mode: string,
    model: string | undefined,
    hitl: HitlRunOptions,
    d: LocalBackendDeps = deps([QWEN, LLAMA]),
    spawnCalls: string[][] = [],
  ) => {
    const root = await workspace();
    const trace = path.join(root, "trace.jsonl");
    const logPath = path.join(root, "tick.log");
    const lines: string[] = [];
    const result = await createLocalBackend(d).run({
      workspace: root,
      prompt: TICK_PROMPT,
      ...(model ? { model } : {}),
      logPath,
      spawnFn: fakeSpawn(spawnCalls),
      env: { FAKE_PI_MODE: mode, FAKE_PI_TRACE: trace },
      log: (l) => lines.push(l),
      render: { feed: () => {}, end: () => {} },
      hitl,
    });
    const runs = (await readFile(trace, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map(
        (l) =>
          JSON.parse(l) as {
            args: string[];
            prompts: string[];
            offline: string | null;
            telemetry: string | null;
            agentDir: string | null;
          },
      );
    return { result, runs, lines, log: await readFile(logPath, "utf8") };
  };

  it("ollama tick: temp provider, pointer prompt over rpc, sentinel read, temp dir removed", async () => {
    const { result, runs, lines, log } = await run("tick", LLAMA.id, { isTTY: false });
    expect(result.exitCode).toBe(0);
    expect(result.lastResult?.resultText).toContain("LOOP_TICK_RESULT: continue");
    expect(result.lastResult?.isError).toBe(false);
    expect(result.usage?.total()).toMatchObject({ inputTokens: 300, outputTokens: 40 });
    const [first] = runs;
    expect(first?.args.slice(0, 5)).toEqual([
      "--mode",
      "rpc",
      "--no-session",
      "--offline",
      "--no-extensions",
    ]);
    expect(first?.args.slice(-4)).toEqual(["--provider", LOCAL_PROVIDER, "--model", "llama3.1:8b"]);
    const extension = first?.args[first.args.indexOf("--extension") + 1] ?? "";
    expect(path.basename(extension)).toBe("provider.ts");
    expect(await exists(path.dirname(extension))).toBe(false);
    expect(first?.prompts).toHaveLength(1);
    expect(first?.prompts[0]).toContain("Read `.cursor/commands/run-plan.md` now");
    expect(first?.prompts[0]).toContain("thin adapter for pi");
    expect(first?.prompts[0]?.endsWith(TICK_PROMPT)).toBe(true);
    expect(first?.offline).toBe("1");
    expect(first?.telemetry).toBe("0");
    // pi's agent dir is the run's own, next to the provider, gone after the run.
    expect(first?.agentDir).toBe(path.join(path.dirname(extension), "pi-agent"));
    expect(lines.join("\n")).toContain("local tick: pi --mode rpc on ollama:llama3.1:8b");
    // The log keeps pi's raw JSONL, not the translation.
    expect(log).toContain('"type":"agent_settled"');
    expect(log).not.toContain('"type":"result"');
  });

  it("omarchy tick: loads the printed overlay with --extension, provider and model from Omarchy", async () => {
    const { runs } = await run("tick", QWEN.id, { isTTY: false });
    expect(runs[0]?.args).toContain(OVERLAY);
    expect(runs[0]?.args.slice(-4)).toEqual([
      "--provider",
      "omarchy-local",
      "--model",
      "qwen3.8-27b-gufo",
    ]);
  });

  it("relays a gate answer as the next rpc prompt in the same child", async () => {
    const written: string[] = [];
    const { result, runs } = await run("gate", LLAMA.id, {
      isTTY: true,
      readAnswer: scripted([{ kind: "line", text: "2" }]),
      write: (t) => written.push(t),
    });
    expect(result.exitCode).toBe(0);
    expect(result.hitl?.replies.map((r) => r.line)).toEqual([
      "HITL_REPLY: demo | operator reply 2 | Beta",
    ]);
    expect(result.hitl?.stop).toBeUndefined();
    expect(runs).toHaveLength(1);
    expect(runs[0]?.prompts[1]).toBe("HITL_REPLY: demo | operator reply 2 | Beta");
    expect(result.lastResult?.resultText).toContain(
      "received: HITL_REPLY: demo | operator reply 2 | Beta",
    );
    expect(written.join("")).toContain("→ HITL_REPLY: demo | operator reply 2 | Beta");
  });

  it("a non-TTY gate outside driver mode stops honestly (no default answer)", async () => {
    const { result, runs } = await run("gate", LLAMA.id, { isTTY: false, killAfterMs: 50 });
    expect(result.hitl?.stop?.cause).toBe("no TTY");
    expect(runs[0]?.prompts).toHaveLength(1);
  });

  it("a model error reaches the loop as an error result (point 10), never success", async () => {
    const { result } = await run("error", LLAMA.id, { isTTY: false });
    expect(result.lastResult?.isError).toBe(true);
    expect(result.lastResult?.errors).toEqual(["connection refused (fake)"]);
  });

  it("a prompt pi refuses is an error result and the child still exits", async () => {
    const { result } = await run("refuse", LLAMA.id, { isTTY: false });
    expect(result.lastResult?.isError).toBe(true);
  });

  it("no model, an unknown model or pi missing: stops before spawning anything", async () => {
    const spawnCalls: string[][] = [];
    const backend = (d: LocalBackendDeps) => createLocalBackend(d);
    const base = {
      workspace: await workspace(),
      prompt: TICK_PROMPT,
      logPath: path.join(os.tmpdir(), "agent-kit-local-never.log"),
      spawnFn: fakeSpawn(spawnCalls),
      log: () => {},
    };
    await expect(backend(deps([LLAMA])).run(base)).rejects.toThrow(
      /--model <source>:<id> is required.*agent-kit models/,
    );
    await expect(backend(deps([LLAMA])).run({ ...base, model: "ollama:other" })).rejects.toThrow(
      /not listed on this machine/,
    );
    await expect(
      backend(deps([{ ...LLAMA, runnable: false, reason: "pi not on PATH" }], false)).run({
        ...base,
        model: LLAMA.id,
      }),
    ).rejects.toThrow(/not runnable \(pi not on PATH\).*does not fall back/);
    expect(spawnCalls).toEqual([]);
  });

  it("the temp provider is removed when pi fails to start", async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "agent-kit-local-tmproot-"));
    const failing = (() => {
      throw new Error("spawn pi ENOENT");
    }) as unknown as SpawnFn;
    await expect(
      createLocalBackend({ ...deps([LLAMA]), tmpRoot }).run({
        workspace: await workspace(),
        prompt: TICK_PROMPT,
        model: LLAMA.id,
        logPath: path.join(tmpRoot, "tick.log"),
        spawnFn: failing,
        log: () => {},
        hitl: { isTTY: false },
      }),
    ).rejects.toThrow(/local backend failed to start/);
    const { readdir } = await import("node:fs/promises");
    expect((await readdir(tmpRoot)).filter((n) => n.startsWith("agent-kit-local-"))).toEqual([]);
  });

  it("a slash prompt without its SoT file fails closed before a model is prepared", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agent-kit-local-empty-"));
    const { calls, execFn } = fakeExec({ "overlay pi qwen3.8-27b-gufo": [overlayOk] });
    await expect(
      createLocalBackend({ ...deps([QWEN]), execFn }).run({
        workspace: root,
        prompt: TICK_PROMPT,
        model: QWEN.id,
        logPath: path.join(root, "tick.log"),
        log: () => {},
      }),
    ).rejects.toThrow(/run-plan.md is missing/);
    expect(calls).toEqual([]);
  });
});

describe("local backend registration (points 1-3)", () => {
  it("is a backend id, binary pi, registered and explicit-only", async () => {
    expect(isBackendId("local")).toBe(true);
    expect(getBackend("local").id).toBe("local");
    expect(EXPLICIT_ONLY_BACKENDS).toContain("local");
    // auto never resolves local, even when pi is the only agent CLI on PATH.
    const onlyPi = async (bin: string) => (bin === "pi" ? "/usr/bin/pi" : null);
    const auto = await detectAgentBackend("auto", onlyPi);
    expect(auto.ok).toBe(false);
    expect(await detectAgentBackend("local", onlyPi)).toEqual({
      ok: true,
      id: "local",
      bin: "/usr/bin/pi",
    });
    const missing = await detectAgentBackend("local", async () => null);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.message).toContain("pi not found on PATH");
      expect(missing.message).toContain("never falls back to a paid engine");
    }
  });

  it("model roles accept worker.backend local with a <source>:<id> model", () => {
    expect(parseModelRoles({ worker: { backend: "local", model: "ollama:llama3.1:8b" } })).toEqual({
      ok: true,
      roles: { worker: { backend: "local", model: "ollama:llama3.1:8b" } },
    });
    expect(ROLE_CAPABILITIES.local).toEqual({
      workerModel: true,
      subworkerModel: false,
      reviewer: false,
    });
  });

  it("run-plan refuses --on-limit and a bad model on --backend local before the loop starts", () => {
    expect(localRunProblem("omarchy:qwen3.8-27b-gufo", "claude")).toMatch(
      /--on-limit is not available with --backend local/,
    );
    expect(localRunProblem(undefined, "")).toMatch(/agent-kit models/);
    expect(localRunProblem("omarchy:qwen3.8-27b-gufo", "")).toBeNull();
  });
});
