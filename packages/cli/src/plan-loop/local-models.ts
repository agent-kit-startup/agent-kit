/**
 * Local model discovery for `agent-kit models` (ADR 2026-11-28_local-model-backend-pi, points 4,
 * 5 and 11). Read-only detection: it never starts, stops or calls a model, never reads or sends
 * credentials and only talks to loopback addresses.
 *
 * Sources, listed in this order and probed concurrently, each with its own short timeout and
 * failing open with a note (absent command, refused port, timeout, bad JSON never throw):
 *   1. `omarchy-models status --json`, only when the command is on PATH (kind `text` only);
 *   2. Ollama `GET http://127.0.0.1:11434/api/tags` (cloud tags skipped);
 *   3. LM Studio `GET http://127.0.0.1:1234/v1/models`;
 *   4. llama.cpp server `GET http://127.0.0.1:8080/v1/models`.
 *
 * Ids are `<source>:<source id>`; the l3 `local` backend maps them to pi's provider and model.
 */
import { execFile } from "node:child_process";
import { whichBinary } from "./backends.js";
import type { WhichFn } from "./detect.js";

export const LOCAL_MODELS_SCHEMA_VERSION = 1;
export const DEFAULT_SOURCE_TIMEOUT_MS = 1500;

export type LocalModelSource = "omarchy" | "ollama" | "lmstudio" | "llamacpp";
export const LOCAL_MODEL_SOURCES: readonly LocalModelSource[] = [
  "omarchy",
  "ollama",
  "lmstudio",
  "llamacpp",
];

/**
 * `running`: the server answers and serves the model now (Ollama, LM Studio and llama.cpp load a
 * listed model on demand, so a listed model counts as running when the server answers).
 * `stopped`: an Omarchy recipe that fits but whose unit is not running (l3 starts it on a run).
 * `not-fit`: an Omarchy recipe that does not fit this machine now (`fits: false`).
 */
export type LocalModelState = "running" | "stopped" | "not-fit";

export interface LocalModel {
  id: string;
  label: string;
  source: LocalModelSource;
  /** OpenAI-compatible base URL, ending in `/v1`. Always loopback. */
  endpoint: string;
  state: LocalModelState;
  /** pi is on PATH and the state allows a run (`running`, or a `stopped` Omarchy recipe). */
  runnable: boolean;
  contextWindow?: number;
  vendor?: string;
  /** Why the model does not fit, or why it is not runnable. */
  reason?: string;
}

export interface LocalModelSourceStatus {
  source: LocalModelSource;
  /** The source answered with a usable payload (possibly zero models). */
  ok: boolean;
  note?: string;
}

export interface LocalModelsReport {
  schemaVersion: typeof LOCAL_MODELS_SCHEMA_VERSION;
  models: LocalModel[];
  sources: LocalModelSourceStatus[];
  pi: { found: boolean };
}

export type ExecResult =
  | { ok: true; stdout: string }
  | { ok: false; reason: "missing" | "timeout" | "failed"; detail?: string };

/** Runs a command without a shell (argv only) and resolves; never rejects. */
export type ExecFn = (file: string, args: string[], timeoutMs: number) => Promise<ExecResult>;

/** The subset of `fetch` this module uses (injected in tests; no real network there). */
export type FetchFn = (
  url: string,
  init: { signal: AbortSignal; redirect: "manual"; headers: Record<string, string> },
) => Promise<Pick<Response, "status" | "text">>;

export interface DiscoverLocalModelsDeps {
  whichFn?: WhichFn;
  execFn?: ExecFn;
  fetchFn?: FetchFn;
  timeoutMs?: number;
}

export const OLLAMA_BASE = "http://127.0.0.1:11434";
export const LMSTUDIO_BASE = "http://127.0.0.1:1234";
export const LLAMACPP_BASE = "http://127.0.0.1:8080";

export const defaultExecFn: ExecFn = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    try {
      execFile(
        file,
        args,
        { encoding: "utf8", timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
        (error, stdout) => {
          if (!error) {
            resolve({ ok: true, stdout: String(stdout ?? "") });
            return;
          }
          const err = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string };
          if (err.code === "ENOENT") resolve({ ok: false, reason: "missing" });
          else if (err.killed) resolve({ ok: false, reason: "timeout" });
          else resolve({ ok: false, reason: "failed", detail: firstLine(err.message) });
        },
      );
    } catch (err) {
      resolve({ ok: false, reason: "failed", detail: firstLine(String(err)) });
    }
  });

const defaultFetchFn: FetchFn = (url, init) => fetch(url, init);

function firstLine(text: string): string {
  return (text.split("\n")[0] ?? "").trim().slice(0, 200);
}

/** True for `127.0.0.0/8`, `localhost` and `::1` http(s) URLs. */
export function isLoopbackUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return host === "localhost" || host === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(host);
}

type JsonResult = { ok: true; value: unknown } | { ok: false; note: string };

function hostPort(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function errorCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  if (e && typeof e.cause?.code === "string") return e.cause.code;
  if (e && typeof e.code === "string") return e.code;
  return undefined;
}

/**
 * GET a loopback URL and parse JSON. Redirects are never followed (a 3xx is a failure note), the
 * abort timer covers headers and body, and every failure becomes a note.
 */
export async function getLoopbackJson(
  url: string,
  fetchFn: FetchFn,
  timeoutMs: number,
): Promise<JsonResult> {
  if (!isLoopbackUrl(url)) return { ok: false, note: `not a loopback address: ${url}` };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      signal: controller.signal,
      redirect: "manual",
      headers: { accept: "application/json" },
    });
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, note: `redirect refused (HTTP ${res.status} from ${hostPort(url)})` };
    }
    if (res.status !== 200) return { ok: false, note: `HTTP ${res.status} from ${hostPort(url)}` };
    const body = await res.text();
    try {
      return { ok: true, value: JSON.parse(body) as unknown };
    } catch {
      return { ok: false, note: `malformed JSON from ${hostPort(url)}` };
    }
  } catch (err) {
    if (controller.signal.aborted) {
      return { ok: false, note: `no answer within ${timeoutMs} ms (${hostPort(url)})` };
    }
    const code = errorCode(err);
    if (code === "ECONNREFUSED")
      return { ok: false, note: `connection refused (${hostPort(url)})` };
    return {
      ok: false,
      note: `request failed (${hostPort(url)}${code ? `, ${code}` : ""})`,
    };
  } finally {
    clearTimeout(timer);
    // Releases an unread body (3xx, non-200) so no socket keeps the CLI alive.
    controller.abort();
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

function positiveInt(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined;
}

/** A model before `runnable` is decided (it depends on pi). */
type Listed = Omit<LocalModel, "runnable">;
type SourceOutcome = { status: LocalModelSourceStatus; models: Listed[] };

function joinNotes(notes: string[]): string | undefined {
  return notes.length > 0 ? notes.join("; ") : undefined;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Parse `omarchy-models status --json` (models keyed by recipe). Exported for tests. */
export function parseOmarchyStatus(value: unknown): SourceOutcome {
  const source: LocalModelSource = "omarchy";
  if (!isRecord(value) || !isRecord(value.models)) {
    return {
      status: { source, ok: false, note: "unexpected JSON shape (no models object)" },
      models: [],
    };
  }
  const models: Listed[] = [];
  let nonLoopback = 0;
  let noEndpoint = 0;
  for (const [key, raw] of Object.entries(value.models)) {
    if (!isRecord(raw) || raw.kind !== "text") continue;
    const recipe = str(raw.recipe) ?? str(key);
    if (!recipe) continue;
    const endpoint = str(raw.endpoint);
    if (!endpoint) {
      noEndpoint += 1;
      continue;
    }
    if (!isLoopbackUrl(endpoint)) {
      nonLoopback += 1;
      continue;
    }
    const running = raw.unit === "active" && raw.sub_state === "running";
    const state: LocalModelState = running ? "running" : raw.fits === false ? "not-fit" : "stopped";
    const reason = state === "not-fit" ? (str(raw.fit_reason) ?? "does not fit") : undefined;
    const model: Listed = {
      id: `${source}:${recipe}`,
      label: str(raw.name) ?? recipe,
      source,
      endpoint: endpoint.replace(/\/+$/, ""),
      state,
    };
    const ctx = positiveInt(raw.ctx);
    if (ctx) model.contextWindow = ctx;
    const vendor = str(raw.vendor);
    if (vendor) model.vendor = vendor;
    if (reason) model.reason = reason;
    models.push(model);
  }
  const notes: string[] = [];
  if (nonLoopback > 0) notes.push(`skipped ${plural(nonLoopback, "non-loopback model")}`);
  if (noEndpoint > 0) notes.push(`skipped ${plural(noEndpoint, "model")} without an endpoint`);
  const note = joinNotes(notes);
  return { status: note ? { source, ok: true, note } : { source, ok: true }, models };
}

/** Ollama tags that run on Ollama's servers, not on this machine. */
export function isOllamaCloudModel(entry: Record<string, unknown>, name: string): boolean {
  return name.endsWith(":cloud") || name.endsWith("-cloud") || str(entry.remote_host) !== undefined;
}

/**
 * Parse Ollama `/api/tags`. Rule: Ollama loads a model on its first request, so every listed
 * local tag is `running` while the server answers (no `/api/ps` call). Cloud tags and tags whose
 * `capabilities` list lacks `completion` (embedding models) are skipped. `contextWindow` is left
 * out: `details.context_length` is the architecture maximum, not the context Ollama serves.
 */
export function parseOllamaTags(value: unknown): SourceOutcome {
  const source: LocalModelSource = "ollama";
  if (!isRecord(value) || !Array.isArray(value.models)) {
    return {
      status: { source, ok: false, note: "unexpected JSON shape (no models array)" },
      models: [],
    };
  }
  const models: Listed[] = [];
  let cloud = 0;
  let notText = 0;
  for (const raw of value.models) {
    if (!isRecord(raw)) continue;
    const name = str(raw.name) ?? str(raw.model);
    if (!name) continue;
    if (isOllamaCloudModel(raw, name)) {
      cloud += 1;
      continue;
    }
    if (Array.isArray(raw.capabilities) && !raw.capabilities.includes("completion")) {
      notText += 1;
      continue;
    }
    const model: Listed = {
      id: `${source}:${name}`,
      label: name,
      source,
      endpoint: `${OLLAMA_BASE}/v1`,
      state: "running",
    };
    const details = isRecord(raw.details) ? raw.details : undefined;
    const family = details ? str(details.family) : undefined;
    if (family) model.vendor = family;
    models.push(model);
  }
  const notes: string[] = [];
  if (cloud > 0) notes.push(`skipped ${plural(cloud, "cloud model")}`);
  if (notText > 0) notes.push(`skipped ${plural(notText, "non-text model")}`);
  const note = joinNotes(notes);
  return { status: note ? { source, ok: true, note } : { source, ok: true }, models };
}

/** Parse an OpenAI-compatible `/v1/models` list (LM Studio, llama.cpp server). */
export function parseOpenAiModels(
  source: "lmstudio" | "llamacpp",
  base: string,
  value: unknown,
): SourceOutcome {
  if (!isRecord(value) || !Array.isArray(value.data)) {
    return {
      status: { source, ok: false, note: "unexpected JSON shape (no data array)" },
      models: [],
    };
  }
  const models: Listed[] = [];
  for (const raw of value.data) {
    if (!isRecord(raw)) continue;
    const id = str(raw.id);
    if (!id) continue;
    const model: Listed = {
      id: `${source}:${id}`,
      label: id,
      source,
      endpoint: `${base}/v1`,
      state: "running",
    };
    const owner = str(raw.owned_by);
    if (owner && owner !== "organization_owner" && owner !== "llamacpp") model.vendor = owner;
    models.push(model);
  }
  return { status: { source, ok: true }, models };
}

async function probeOmarchy(deps: Required<DiscoverLocalModelsDeps>): Promise<SourceOutcome> {
  const source: LocalModelSource = "omarchy";
  const bin = await deps.whichFn("omarchy-models");
  if (!bin)
    return { status: { source, ok: false, note: "omarchy-models not on PATH" }, models: [] };
  const run = await deps.execFn(bin, ["status", "--json"], deps.timeoutMs);
  if (!run.ok) {
    const note =
      run.reason === "missing"
        ? "omarchy-models not on PATH"
        : run.reason === "timeout"
          ? `omarchy-models status gave no answer within ${deps.timeoutMs} ms`
          : `omarchy-models status failed${run.detail ? `: ${run.detail}` : ""}`;
    return { status: { source, ok: false, note }, models: [] };
  }
  let value: unknown;
  try {
    value = JSON.parse(run.stdout);
  } catch {
    return {
      status: { source, ok: false, note: "malformed JSON from omarchy-models status" },
      models: [],
    };
  }
  return parseOmarchyStatus(value);
}

async function probeHttp(
  source: "ollama" | "lmstudio" | "llamacpp",
  deps: Required<DiscoverLocalModelsDeps>,
): Promise<SourceOutcome> {
  const url =
    source === "ollama"
      ? `${OLLAMA_BASE}/api/tags`
      : `${source === "lmstudio" ? LMSTUDIO_BASE : LLAMACPP_BASE}/v1/models`;
  const got = await getLoopbackJson(url, deps.fetchFn, deps.timeoutMs);
  if (!got.ok) return { status: { source, ok: false, note: got.note }, models: [] };
  if (source === "ollama") return parseOllamaTags(got.value);
  return parseOpenAiModels(
    source,
    source === "lmstudio" ? LMSTUDIO_BASE : LLAMACPP_BASE,
    got.value,
  );
}

/** Never-throwing wrapper: an unexpected error in one source becomes that source's note. */
async function safely(
  source: LocalModelSource,
  run: () => Promise<SourceOutcome>,
): Promise<SourceOutcome> {
  try {
    return await run();
  } catch (err) {
    return {
      status: { source, ok: false, note: `probe failed: ${firstLine(String(err))}` },
      models: [],
    };
  }
}

/**
 * List local text models. Sources are probed concurrently and reported in the fixed order above;
 * the result is always a report (empty `models` plus notes when nothing answers).
 */
export async function discoverLocalModels(
  deps: DiscoverLocalModelsDeps = {},
): Promise<LocalModelsReport> {
  const full: Required<DiscoverLocalModelsDeps> = {
    whichFn: deps.whichFn ?? whichBinary,
    execFn: deps.execFn ?? defaultExecFn,
    fetchFn: deps.fetchFn ?? defaultFetchFn,
    timeoutMs: deps.timeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS,
  };
  const [piPath, ...outcomes] = await Promise.all([
    full.whichFn("pi").catch(() => null),
    safely("omarchy", () => probeOmarchy(full)),
    safely("ollama", () => probeHttp("ollama", full)),
    safely("lmstudio", () => probeHttp("lmstudio", full)),
    safely("llamacpp", () => probeHttp("llamacpp", full)),
  ]);
  const piFound = Boolean(piPath);
  const models: LocalModel[] = outcomes.flatMap((o) =>
    o.models.map((m) => {
      const runnable = piFound && m.state !== "not-fit";
      const { id, label, source, endpoint, state, ...optional } = m;
      const out: LocalModel = { id, label, source, endpoint, state, runnable, ...optional };
      if (!runnable && !out.reason) out.reason = "pi not on PATH";
      return out;
    }),
  );
  return {
    schemaVersion: LOCAL_MODELS_SCHEMA_VERSION,
    models,
    sources: outcomes.map((o) => o.status),
    pi: { found: piFound },
  };
}

/** Compact text table for `agent-kit models` without `--json`. */
export function renderLocalModels(report: LocalModelsReport): string {
  const lines: string[] = [];
  if (report.models.length === 0) {
    lines.push("No local text models found.");
  } else {
    const rows = report.models.map((m) => [
      m.id,
      m.state,
      m.runnable ? "yes" : "no",
      m.endpoint,
      m.reason ?? "",
    ]);
    const header = ["ID", "STATE", "RUNNABLE", "ENDPOINT", "NOTE"];
    const widths = header.map((h, i) =>
      Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
    );
    const fmt = (cells: string[]) =>
      cells
        .map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i] ?? 0)))
        .join("  ")
        .trimEnd();
    lines.push(fmt(header), ...rows.map(fmt));
  }
  lines.push("");
  for (const s of report.sources) {
    lines.push(`${s.source}: ${s.ok ? "ok" : "unavailable"}${s.note ? ` (${s.note})` : ""}`);
  }
  lines.push(`pi: ${report.pi.found ? "found" : "not on PATH (no model is runnable)"}`);
  return lines.join("\n");
}
