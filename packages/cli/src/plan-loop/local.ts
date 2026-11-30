/**
 * `local` tick backend (ADR 2026-11-28_local-model-backend-pi). Runs one tick
 * on a model installed on this machine, through the user's unmodified `pi`.
 *
 * - **Model.** `--model <source>:<id>` (point 4), resolved through the same
 *   read-only discovery as `agent-kit models` (local-models.ts). An unknown id
 *   or a model that is not runnable stops the tick with a message naming
 *   `agent-kit models`; there is no fallback to any other engine (point 2).
 * - **Provider, no config writes (point 6).** Omarchy models go through
 *   Omarchy's own interface, `omarchy-models overlay pi <recipe>` (extension
 *   path, provider, model on three lines); other sources get a minimal
 *   OpenAI-compatible provider extension in a kit-owned temporary directory,
 *   removed when the tick ends. Local servers get a placeholder key and the
 *   Omarchy overlay carries its own key reference (point 11).
 * - **Stopped Omarchy model (point 7).** Started with `omarchy-models start
 *   <recipe>` before pi runs; `onProgress` reports `starting`, `loading`
 *   (every few seconds), then `ready` or `failed`.
 * - **Isolation (point 8).** `--no-extensions` plus only the kit's explicit
 *   `--extension`, no skills, no prompt templates, project-local pi files
 *   ignored (`--no-approve`), no session file, `--offline`, and a temporary
 *   `PI_CODING_AGENT_DIR` (pi writes its `auth.json` / `models-store.json`
 *   there, never into `~/.pi/agent`).
 * - **HITL relay (point 9): pi `--mode rpc`.** One child per tick; the tick
 *   prompt and every operator answer are `prompt` commands on stdin. The log
 *   keeps pi's raw JSONL; the renderer and the relay see a claude-style
 *   stream-json translation (`agent_settled` closes a turn as a `result`), so
 *   gate detection, `LOOP_TICK_RESULT` and driver events work unchanged.
 * - **Prompt.** pi has no kit slash commands under `--no-prompt-templates`, so
 *   a prompt that opens with `/<name>` gets the codex-style pointer to
 *   `.cursor/commands/<name>.md` (fail closed when the file is missing).
 * - **Small models (point 10).** A provider error, an aborted run or a turn
 *   without the sentinel reaches the loop as a failed tick, never a success.
 */

import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  type AgentBackend,
  type BackendProgress,
  claudeRedactions,
  mergeChildEnv,
  redactSecrets,
  resolveHitlRunOptions,
  spawnLogged,
  whichBinary,
} from "./backends.js";
import { codexPrompt } from "./codex.js";
import type { WhichFn } from "./detect.js";
import {
  defaultExecFn,
  discoverLocalModels,
  type ExecFn,
  isLoopbackUrl,
  LOCAL_MODEL_SOURCES,
  type LocalModel,
  type LocalModelSource,
  type LocalModelsReport,
  parseOmarchyStatus,
} from "./local-models.js";
import { ROLE_MODEL_ID } from "./model-roles.js";

/** pi provider name of the kit's temporary provider extension (non-Omarchy sources). */
export const LOCAL_PROVIDER = "agent-kit-local";
/** Key sent to local servers that need none (no `$` / `!`: pi would read an env var or run a command). */
export const LOCAL_PLACEHOLDER_KEY = "agent-kit-local-no-key";
/** Context window assumed when the source does not report one (Ollama, LM Studio, llama.cpp). */
export const LOCAL_DEFAULT_CONTEXT_WINDOW = 32768;
export const LOCAL_DEFAULT_MAX_TOKENS = 8192;
/** Upper bound for `omarchy-models start` plus the wait until the unit reports running. */
export const OMARCHY_START_TIMEOUT_MS = 10 * 60_000;
const OMARCHY_OVERLAY_TIMEOUT_MS = 30_000;
const OMARCHY_STATUS_TIMEOUT_MS = 10_000;
const LOADING_HEARTBEAT_MS = 5_000;
const STATUS_POLL_MS = 2_000;
/** An Omarchy recipe on this machine (`host/recipe` on a paired machine is out of scope, ADR point 5). */
const OMARCHY_RECIPE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const modelsHint = "List the models on this machine with `agent-kit models`.";

export type ParsedLocalModelId =
  | { ok: true; id: string; source: LocalModelSource; sourceId: string }
  | { ok: false; message: string };

/**
 * `<source>:<id>` with a known source (ADR point 4). The whole id must also
 * match the model-roles id rule (`ROLE_MODEL_ID`): it reaches pi as argv, and
 * a source id outside that rule (spaces, `@`, longer than 128) is refused
 * with a message instead of being passed on.
 */
export function parseLocalModelId(raw: string | undefined): ParsedLocalModelId {
  const id = (raw ?? "").trim();
  const sources = LOCAL_MODEL_SOURCES.join(", ");
  if (!id) {
    return {
      ok: false,
      message: `local backend: --model <source>:<id> is required (sources: ${sources}). ${modelsHint}`,
    };
  }
  const colon = id.indexOf(":");
  const source = colon > 0 ? id.slice(0, colon) : "";
  const sourceId = colon > 0 ? id.slice(colon + 1) : "";
  if (!(LOCAL_MODEL_SOURCES as readonly string[]).includes(source) || !sourceId) {
    return {
      ok: false,
      message: `local backend: model ${JSON.stringify(id)} is not <source>:<id> with a source among ${sources}. ${modelsHint}`,
    };
  }
  if (!ROLE_MODEL_ID.test(id)) {
    return {
      ok: false,
      message: `local backend: model ${JSON.stringify(id)} has characters the kit does not pass to a model (allowed: letters, digits and . _ : / + = , [ ] -, at most 128). Give the model a plain name in its server, then pick it from \`agent-kit models\`.`,
    };
  }
  if (source === "omarchy" && !OMARCHY_RECIPE.test(sourceId)) {
    return {
      ok: false,
      message: `local backend: ${JSON.stringify(id)} is not an Omarchy recipe on this machine (a model shared by another host is out of scope). ${modelsHint}`,
    };
  }
  return { ok: true, id, source: source as LocalModelSource, sourceId };
}

/** The listed model for `id`, when it is runnable; a message naming `agent-kit models` otherwise. */
export function findRunnableLocalModel(
  id: string,
  report: LocalModelsReport,
): { ok: true; model: LocalModel } | { ok: false; message: string } {
  const model = report.models.find((m) => m.id === id);
  if (!model) {
    const listed = report.models.map((m) => m.id);
    return {
      ok: false,
      message: `local backend: ${id} is not listed on this machine (${listed.length > 0 ? `listed: ${listed.join(", ")}` : "no local text models found"}). ${modelsHint} The kit does not fall back to another engine.`,
    };
  }
  if (!model.runnable) {
    return {
      ok: false,
      message: `local backend: ${id} is not runnable (${model.reason ?? model.state}). ${modelsHint} The kit does not fall back to another engine.`,
    };
  }
  return { ok: true, model };
}

/** What pi needs to reach the model: extension files, provider and model id. */
export interface LocalProviderSetup {
  extensions: string[];
  provider: string;
  model: string;
  /** Kit-owned temporary directory removed after the run (agent dir, provider extension). */
  tempDir?: string;
  /**
   * pi's agent dir for the run (`PI_CODING_AGENT_DIR`), inside `tempDir`: pi
   * neither reads nor writes `~/.pi/agent` during a local tick.
   */
  agentDir?: string;
}

export interface LocalBackendDeps {
  /** Discovery (default: `discoverLocalModels` with the deps below). */
  discover?: () => Promise<LocalModelsReport>;
  /** Command runner for `omarchy-models` (default: execFile, no shell). */
  execFn?: ExecFn;
  whichFn?: WhichFn;
  /** Parent of the kit's temporary directory (default: os.tmpdir()). */
  tmpRoot?: string;
  startTimeoutMs?: number;
  heartbeatMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Source of the temporary provider extension (config embedded as JSON, never interpolated). */
export function localProviderSource(model: LocalModel, sourceId: string): string {
  const config = {
    name: "Agent Kit local model",
    baseUrl: model.endpoint,
    apiKey: LOCAL_PLACEHOLDER_KEY,
    api: "openai-completions",
    models: [
      {
        type: "chat",
        id: sourceId,
        name: model.label,
        reasoning: false,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: model.contextWindow ?? LOCAL_DEFAULT_CONTEXT_WINDOW,
        maxTokens: LOCAL_DEFAULT_MAX_TOKENS,
      },
    ],
  };
  return [
    "// Generated by agent-kit for one local-model tick (ADR 2026-11-28_local-model-backend-pi point 6); removed when the tick ends.",
    `const config = ${JSON.stringify(config, null, 2)};`,
    "export default function (pi) {",
    `  pi.registerProvider(${JSON.stringify(LOCAL_PROVIDER)}, config);`,
    "}",
    "",
  ].join("\n");
}

function execFailure(
  what: string,
  run: { ok: false; reason: string; detail?: string },
  timeoutMs: number,
): string {
  if (run.reason === "missing") return `${what}: omarchy-models not on PATH`;
  if (run.reason === "timeout")
    return `${what}: no answer within ${Math.round(timeoutMs / 1000)} s`;
  return `${what} failed${run.detail ? `: ${run.detail}` : ""}`;
}

/** Start a stopped Omarchy recipe and wait until its unit reports running. */
async function startOmarchyRecipe(
  bin: string,
  model: LocalModel,
  recipe: string,
  deps: LocalBackendDeps,
  progress: (p: BackendProgress) => void,
): Promise<void> {
  const exec = deps.execFn ?? defaultExecFn;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = deps.startTimeoutMs ?? OMARCHY_START_TIMEOUT_MS;
  const t0 = now();
  const report = (phase: BackendProgress["phase"], detail?: string) =>
    progress({
      kind: "model_loading",
      model: model.id,
      phase,
      elapsedMs: now() - t0,
      ...(detail ? { detail } : {}),
    });
  report("starting");
  const heartbeat = setInterval(() => report("loading"), deps.heartbeatMs ?? LOADING_HEARTBEAT_MS);
  heartbeat.unref?.();
  try {
    const started = await exec(bin, ["start", recipe], timeoutMs);
    if (!started.ok)
      throw new Error(execFailure(`omarchy-models start ${recipe}`, started, timeoutMs));
    for (;;) {
      const status = await exec(bin, ["status", "--json"], OMARCHY_STATUS_TIMEOUT_MS);
      if (status.ok) {
        let state: string | undefined;
        try {
          state = parseOmarchyStatus(JSON.parse(status.stdout)).models.find(
            (m) => m.id === model.id,
          )?.state;
        } catch {
          state = undefined;
        }
        if (state === "running") break;
        if (state === "not-fit") throw new Error(`${model.id} does not fit this machine now`);
      }
      if (now() - t0 >= timeoutMs) {
        throw new Error(
          `${model.id} did not report running within ${Math.round(timeoutMs / 1000)} s`,
        );
      }
      await sleep(deps.pollMs ?? STATUS_POLL_MS);
    }
    report("ready");
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    report("failed", detail);
    throw new Error(`local backend: ${detail}. The kit does not fall back to another engine.`);
  } finally {
    clearInterval(heartbeat);
  }
}

/**
 * Map a runnable model to pi's extension, provider and model. Omarchy: start
 * a stopped recipe, then ask `omarchy-models overlay pi <recipe>` (the kit
 * never edits the file it prints). Other sources: a temporary provider
 * extension. Either way a kit-owned temporary directory holds pi's agent dir
 * for the run; the caller removes it with `cleanupLocalProvider`.
 */
export async function prepareLocalProvider(
  model: LocalModel,
  parsed: { source: LocalModelSource; sourceId: string },
  deps: LocalBackendDeps = {},
  progress: (p: BackendProgress) => void = () => {},
): Promise<LocalProviderSetup> {
  if (!isLoopbackUrl(model.endpoint)) {
    throw new Error(`local backend: ${model.id} is not served from a loopback address`);
  }
  if (parsed.source === "omarchy") {
    const bin = await (deps.whichFn ?? whichBinary)("omarchy-models");
    if (!bin) throw new Error("local backend: omarchy-models not on PATH");
    if (model.state === "stopped") {
      await startOmarchyRecipe(bin, model, parsed.sourceId, deps, progress);
    }
    const exec = deps.execFn ?? defaultExecFn;
    const run = await exec(bin, ["overlay", "pi", parsed.sourceId], OMARCHY_OVERLAY_TIMEOUT_MS);
    if (!run.ok) {
      throw new Error(
        `local backend: ${execFailure(`omarchy-models overlay pi ${parsed.sourceId}`, run, OMARCHY_OVERLAY_TIMEOUT_MS)}`,
      );
    }
    const lines = run.stdout
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const [extension, provider, piModel] = lines;
    if (lines.length !== 3 || !extension || !provider || !piModel || !path.isAbsolute(extension)) {
      throw new Error(
        `local backend: omarchy-models overlay pi ${parsed.sourceId} did not print an extension path, a provider and a model (got ${lines.length} line(s))`,
      );
    }
    return withTempDir(deps, async () => ({ extensions: [extension], provider, model: piModel }));
  }
  return withTempDir(deps, async (dir) => {
    const file = path.join(dir, "provider.ts");
    await writeFile(file, localProviderSource(model, parsed.sourceId), { mode: 0o600 });
    return { extensions: [file], provider: LOCAL_PROVIDER, model: parsed.sourceId };
  });
}

/** A fresh kit-owned temp dir (0700) with pi's agent dir in it; removed again if `fill` throws. */
async function withTempDir(
  deps: LocalBackendDeps,
  fill: (dir: string) => Promise<Omit<LocalProviderSetup, "tempDir" | "agentDir">>,
): Promise<LocalProviderSetup> {
  const dir = await mkdtemp(path.join(deps.tmpRoot ?? tmpdir(), "agent-kit-local-"));
  try {
    const agentDir = path.join(dir, "pi-agent");
    await mkdir(agentDir, { mode: 0o700 });
    return { ...(await fill(dir)), tempDir: dir, agentDir };
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
}

/** Remove the kit-owned temporary directory, if any. Never throws. */
export async function cleanupLocalProvider(setup: LocalProviderSetup): Promise<void> {
  if (!setup.tempDir) return;
  await rm(setup.tempDir, { recursive: true, force: true }).catch(() => undefined);
}

/** pi argv for one tick (prompts arrive on stdin as rpc `prompt` commands). */
export function localPiArgs(setup: Pick<LocalProviderSetup, "extensions" | "provider" | "model">) {
  return [
    "--mode",
    "rpc",
    "--no-session",
    "--offline",
    "--no-extensions",
    ...setup.extensions.flatMap((file) => ["--extension", file]),
    "--no-skills",
    "--no-prompt-templates",
    "--no-approve",
    "--provider",
    setup.provider,
    "--model",
    setup.model,
  ];
}

/**
 * Child env: the caller's env plus pi's switches for no startup network and
 * no telemetry, and the run's own agent dir (so `~/.pi/agent` is untouched).
 */
export function localChildEnv(overrides?: NodeJS.ProcessEnv, agentDir?: string): NodeJS.ProcessEnv {
  return {
    ...mergeChildEnv(overrides),
    PI_OFFLINE: "1",
    PI_SKIP_VERSION_CHECK: "1",
    PI_TELEMETRY: "0",
    ...(agentDir ? { PI_CODING_AGENT_DIR: agentDir } : {}),
  };
}

/** One rpc `prompt` command (the tick prompt, then each relayed `HITL_REPLY` stamp). */
export function piRpcPromptLine(text: string): string {
  return `${JSON.stringify({ type: "prompt", message: text })}\n`;
}

/** Adapter paragraph for a slash prompt on pi (same contract as the codex pointer). */
export function piSlashPointer(name: string): string {
  return [
    `Read \`.cursor/commands/${name}.md\` now and follow that contract exactly — it is the source of truth for /${name}; this paragraph is only a thin adapter for pi (local model, headless).`,
    "",
    "Adapter rules (pi, headless):",
    "- Ask questions is unavailable here: print one line `HITL_GATE: <ask-id> | <label 1> | <label 2> | ...` immediately followed by the same labels as one numbered list, one list per message, then end your turn and WAIT for the answer (ask-id and labels: `.cursor/skills/core/hitl-gates/SKILL.md`). The answer arrives as your next prompt, `HITL_REPLY: <ask-id> | operator reply <n> | <label>`; cite that line as the Ask provenance.",
    "- Skip or cancel means stop.",
    "- Never `/git-prod` without an explicit operator yes.",
    "- Do not clone Cursor hooks or invent behavior beyond the SoT file.",
  ].join("\n");
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const line = (event: Json) => JSON.stringify(event);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((c): c is Json => isRecord(c) && c.type === "text" && typeof c.text === "string")
    .map((c) => c.text as string)
    .join("\n");
}

/**
 * pi rpc JSONL line → claude-style stream-json lines for the renderer and the
 * relay. `agent_settled` (pi has no automatic work left) closes the turn as a
 * `result` carrying the turn's last assistant text and its summed usage. A
 * provider error, an aborted run, retries that gave up, or a prompt pi refused
 * make that `result` an error. Thinking blocks never reach the text. Non-JSON
 * lines (pi's stderr warnings) pass through as text.
 */
export function createPiTranslator(opts: { model: string; sessionId?: string }) {
  const sessionId = opts.sessionId ?? `pi-${randomUUID()}`;
  let started = false;
  let lastText = "";
  let lastError: string | null = null;
  let usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const result = (error: string | null): string => {
    const out = line({
      type: "result",
      subtype: error ? "error_during_execution" : "success",
      is_error: error !== null,
      result: lastText,
      session_id: sessionId,
      usage: {
        input_tokens: usage.input,
        output_tokens: usage.output,
        cache_read_input_tokens: usage.cacheRead,
        cache_creation_input_tokens: usage.cacheWrite,
      },
      ...(error ? { errors: [error] } : {}),
    });
    lastText = "";
    lastError = null;
    usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    return out;
  };
  return (raw: string): string[] => {
    const text = raw.trim();
    if (!text) return [];
    if (!text.startsWith("{")) return [raw];
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      return [raw];
    }
    if (!isRecord(event)) return [];
    switch (event.type) {
      case "response": {
        if (event.command !== "prompt") return [];
        if (event.success === false) {
          const why = typeof event.error === "string" ? event.error : "rejected";
          return [result(`pi refused the prompt: ${why}`)];
        }
        const data = isRecord(event.data) ? event.data : null;
        if (data?.disposition === "handled") {
          return [result("pi handled the prompt without running the model")];
        }
        return [];
      }
      case "agent_start":
        if (started) return [];
        started = true;
        return [
          line({ type: "system", subtype: "init", session_id: sessionId, model: opts.model }),
        ];
      case "message_end": {
        const message = isRecord(event.message) ? event.message : null;
        if (!message) return [];
        if (message.role === "user") {
          const said = messageText(message.content);
          if (!said) return [];
          return [
            line({
              type: "user",
              isReplay: true,
              message: { role: "user", content: [{ type: "text", text: said }] },
            }),
          ];
        }
        if (message.role !== "assistant") return [];
        const u = isRecord(message.usage) ? message.usage : {};
        usage.input += num(u.input);
        usage.output += num(u.output);
        usage.cacheRead += num(u.cacheRead);
        usage.cacheWrite += num(u.cacheWrite);
        const stop = message.stopReason;
        if (stop === "error" || stop === "aborted") {
          lastError =
            typeof message.errorMessage === "string" && message.errorMessage
              ? message.errorMessage
              : `model turn ended with ${stop}`;
        } else {
          lastError = null;
        }
        const blocks: Json[] = [];
        const content = Array.isArray(message.content) ? message.content : [];
        for (const part of content) {
          if (!isRecord(part)) continue;
          if (part.type === "text" && typeof part.text === "string" && part.text) {
            blocks.push({ type: "text", text: part.text });
          } else if (part.type === "toolCall" && typeof part.name === "string") {
            blocks.push({
              type: "tool_use",
              id: typeof part.id === "string" ? part.id : "",
              name: part.name,
              input: isRecord(part.arguments) ? part.arguments : {},
            });
          }
        }
        const said = messageText(content);
        if (said) lastText = said;
        if (blocks.length === 0) return [];
        return [line({ type: "assistant", message: { role: "assistant", content: blocks } })];
      }
      case "tool_execution_end": {
        const res = isRecord(event.result) ? event.result : {};
        return [
          line({
            type: "user",
            message: {
              role: "user",
              content: [
                {
                  type: "tool_result",
                  tool_use_id: typeof event.toolCallId === "string" ? event.toolCallId : "",
                  content: messageText(res.content),
                  is_error: event.isError === true,
                },
              ],
            },
          }),
        ];
      }
      case "auto_retry_end":
        if (event.success === false) {
          lastError =
            typeof event.finalError === "string" && event.finalError
              ? event.finalError
              : "model request failed after retries";
        }
        return [];
      case "agent_settled":
        return [result(event.aborted === true ? (lastError ?? "pi run aborted") : lastError)];
      default:
        return [];
    }
  };
}

function describeProgress(p: BackendProgress): string {
  const s = Math.round(p.elapsedMs / 1000);
  switch (p.phase) {
    case "starting":
      return `local: starting ${p.model} (omarchy-models start); the tick runs once it is loaded.`;
    case "loading":
      return `local: ${p.model} still loading (${s} s).`;
    case "ready":
      return `local: ${p.model} is running (${s} s).`;
    default:
      return `local: ${p.model} did not start${p.detail ? `: ${p.detail}` : ""}.`;
  }
}

export function createLocalBackend(deps: LocalBackendDeps = {}): AgentBackend {
  return {
    id: "local",
    async resolve() {
      return (deps.whichFn ?? whichBinary)("pi");
    },
    async run(opts) {
      const log = opts.log ?? ((text: string) => console.log(text));
      const parsed = parseLocalModelId(opts.model);
      if (!parsed.ok) throw new Error(parsed.message);
      const report = await (
        deps.discover ??
        (() =>
          discoverLocalModels({
            ...(deps.whichFn ? { whichFn: deps.whichFn } : {}),
            ...(deps.execFn ? { execFn: deps.execFn } : {}),
          }))
      )();
      const found = findRunnableLocalModel(parsed.id, report);
      if (!found.ok) throw new Error(found.message);

      const prepared = await codexPrompt(opts.workspace, opts.prompt, piSlashPointer);
      if (!prepared.ok) {
        throw new Error(
          `local backend: ${prepared.missing} is missing in the workspace, so the tick's leading slash has no contract to point pi at. Install the kit (\`agent-kit install\`) and retry.`,
        );
      }

      const progress = (p: BackendProgress) => {
        log(describeProgress(p));
        opts.onProgress?.(p);
      };
      const setup = await prepareLocalProvider(found.model, parsed, deps, progress);
      try {
        const env = localChildEnv(opts.env, setup.agentDir);
        const redact = claudeRedactions(env);
        log(
          `local tick: pi --mode rpc on ${parsed.id} (provider ${setup.provider}, model ${setup.model}; only the kit's provider extension, temporary pi agent dir, no session file, offline, stdin relay).`,
        );
        try {
          return await spawnLogged("pi", localPiArgs(setup), opts.logPath, {
            cwd: opts.workspace,
            env,
            redact,
            spawnFn: opts.spawnFn,
            hitl: resolveHitlRunOptions(opts.hitl, {
              kind: "stdin-stream-json",
              firstPrompt: prepared.prompt,
              encode: piRpcPromptLine,
            }),
            render: opts.render,
            onSpawn: opts.onSpawn,
            backendId: "local",
            translate: createPiTranslator({ model: parsed.id }),
          });
        } catch (err) {
          // No `cause`: the raw error may carry a secret (see spawnLogged).
          throw new Error(`local backend failed to start: ${redactSecrets(String(err), redact)}`);
        }
      } finally {
        await cleanupLocalProvider(setup);
      }
    },
  };
}

export const localBackend: AgentBackend = createLocalBackend();
