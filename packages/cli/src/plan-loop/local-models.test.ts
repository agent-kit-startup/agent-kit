import { describe, expect, it, vi } from "vitest";
import { runModelsCommand } from "../commands/models.js";
import { CLI_HELP_GROUPS } from "../welcome/help-groups.js";
import {
  discoverLocalModels,
  type ExecFn,
  type FetchFn,
  getLoopbackJson,
  isLoopbackUrl,
  renderLocalModels,
} from "./local-models.js";
import { ROLE_MODEL_ID } from "./model-roles.js";

/** Live shape of `omarchy-models status --json` (2026-11-28 probe, trimmed). */
const OMARCHY_STATUS = {
  models: {
    "inkling-2-mini-gufo": {
      fits: false,
      fit_reason: "Not enough memory",
      shared: false,
      recipe: "inkling-2-mini-gufo",
      kind: "text",
      name: "Inkling 2 Mini",
      vendor: "thinkingmachines",
      runtime: "gufo",
      ctx: 262144,
      unit: "inactive",
      sub_state: "dead",
      port: 11435,
      endpoint: "http://127.0.0.1:11435/v1",
    },
    "qwen3.8-27b-gufo": {
      fits: true,
      fit_reason: "",
      shared: false,
      recipe: "qwen3.8-27b-gufo",
      kind: "text",
      name: "Qwen3.8 27B",
      vendor: "qwen",
      runtime: "gufo",
      ctx: 262144,
      unit: "active",
      sub_state: "running",
      port: 11436,
      endpoint: "http://127.0.0.1:11436/v1",
    },
    "gemma-small-gufo": {
      fits: true,
      fit_reason: "",
      recipe: "gemma-small-gufo",
      kind: "text",
      name: "Gemma Small",
      unit: "inactive",
      sub_state: "dead",
      endpoint: "http://127.0.0.1:11437/v1",
    },
    "flux-image": {
      fits: true,
      recipe: "flux-image",
      kind: "image",
      name: "Flux",
      unit: "active",
      sub_state: "running",
      endpoint: "http://127.0.0.1:11438/v1",
    },
  },
  last: "qwen3.8-27b-gufo",
};

/** Live shape of Ollama `/api/tags` plus a cloud tag and an embedding model. */
const OLLAMA_TAGS = {
  models: [
    {
      name: "llama3.1-8b-32k:latest",
      model: "llama3.1-8b-32k:latest",
      details: { family: "llama", context_length: 131072 },
      capabilities: ["completion", "tools"],
    },
    { name: "gpt-oss:120b-cloud", model: "gpt-oss:120b-cloud", capabilities: ["completion"] },
    { name: "kimi-k2:cloud", model: "kimi-k2:cloud" },
    {
      name: "glm-remote:latest",
      model: "glm-remote:latest",
      remote_host: "https://ollama.com:443",
    },
    { name: "nomic-embed-text:latest", capabilities: ["embedding"] },
  ],
};

const LMSTUDIO_MODELS = {
  object: "list",
  data: [{ id: "qwen/qwen3-8b", object: "model", owned_by: "organization_owner" }],
};
const LLAMACPP_MODELS = {
  object: "list",
  data: [{ id: "gemma-3-1b-it-Q4_K_M.gguf", object: "model", owned_by: "llamacpp" }],
};

type Route =
  | { json: unknown }
  | { body: string }
  | { status: number }
  | { error: unknown }
  | "hang";

function refused(): unknown {
  return Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
  });
}

function fakeFetch(routes: Record<string, Route>): FetchFn & ReturnType<typeof vi.fn> {
  return vi.fn(async (url: string, init: { signal: AbortSignal }) => {
    const route = routes[url];
    if (route === undefined) throw refused();
    if (route === "hang") {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
        );
      });
    }
    if ("error" in route) throw route.error;
    if ("status" in route) return { status: route.status, text: async () => "" };
    const body = "json" in route ? JSON.stringify(route.json) : route.body;
    return { status: 200, text: async () => body };
  }) as unknown as FetchFn & ReturnType<typeof vi.fn>;
}

const which =
  (found: string[]) =>
  async (bin: string): Promise<string | null> =>
    found.includes(bin) ? `/usr/bin/${bin}` : null;

const execOk =
  (payload: unknown): ExecFn =>
  async () => ({ ok: true, stdout: JSON.stringify(payload) });

const ALL_UP: Record<string, Route> = {
  "http://127.0.0.1:11434/api/tags": { json: OLLAMA_TAGS },
  "http://127.0.0.1:1234/v1/models": { json: LMSTUDIO_MODELS },
  "http://127.0.0.1:8080/v1/models": { json: LLAMACPP_MODELS },
};

describe("discoverLocalModels", () => {
  it("lists every source in order with <source>:<id> ids, states and runnable", async () => {
    const execFn = vi.fn(execOk(OMARCHY_STATUS));
    const report = await discoverLocalModels({
      whichFn: which(["pi", "omarchy-models"]),
      execFn,
      fetchFn: fakeFetch(ALL_UP),
      timeoutMs: 50,
    });
    expect(execFn).toHaveBeenCalledWith("/usr/bin/omarchy-models", ["status", "--json"], 50);
    expect(report.schemaVersion).toBe(1);
    expect(report.pi).toEqual({ found: true });
    expect(report.models.map((m) => m.id)).toEqual([
      "omarchy:inkling-2-mini-gufo",
      "omarchy:qwen3.8-27b-gufo",
      "omarchy:gemma-small-gufo",
      "ollama:llama3.1-8b-32k:latest",
      "lmstudio:qwen/qwen3-8b",
      "llamacpp:gemma-3-1b-it-Q4_K_M.gguf",
    ]);
    const byId = Object.fromEntries(report.models.map((m) => [m.id, m]));
    expect(byId["omarchy:qwen3.8-27b-gufo"]).toEqual({
      id: "omarchy:qwen3.8-27b-gufo",
      label: "Qwen3.8 27B",
      source: "omarchy",
      endpoint: "http://127.0.0.1:11436/v1",
      state: "running",
      runnable: true,
      contextWindow: 262144,
      vendor: "qwen",
    });
    expect(byId["omarchy:inkling-2-mini-gufo"]).toMatchObject({
      state: "not-fit",
      runnable: false,
      reason: "Not enough memory",
    });
    // A stopped recipe that fits is runnable: l3 starts it on a run.
    expect(byId["omarchy:gemma-small-gufo"]).toMatchObject({ state: "stopped", runnable: true });
    expect(byId["ollama:llama3.1-8b-32k:latest"]).toEqual({
      id: "ollama:llama3.1-8b-32k:latest",
      label: "llama3.1-8b-32k:latest",
      source: "ollama",
      endpoint: "http://127.0.0.1:11434/v1",
      state: "running",
      runnable: true,
      vendor: "llama",
    });
    expect(byId["lmstudio:qwen/qwen3-8b"]).toMatchObject({
      endpoint: "http://127.0.0.1:1234/v1",
      state: "running",
      runnable: true,
    });
    expect(byId["llamacpp:gemma-3-1b-it-Q4_K_M.gguf"]).toMatchObject({
      endpoint: "http://127.0.0.1:8080/v1",
      runnable: true,
    });
    expect(report.sources).toEqual([
      { source: "omarchy", ok: true },
      { source: "ollama", ok: true, note: "skipped 3 cloud models; skipped 1 non-text model" },
      { source: "lmstudio", ok: true },
      { source: "llamacpp", ok: true },
    ]);
    // ids fit the model-roles model regex (ADR point 3) so roles.worker.model can carry them.
    for (const m of report.models) expect(m.id).toMatch(ROLE_MODEL_ID);
  });

  it("skips the omarchy source with a note when omarchy-models is not on PATH", async () => {
    const execFn = vi.fn(execOk(OMARCHY_STATUS));
    const report = await discoverLocalModels({
      whichFn: which(["pi"]),
      execFn,
      fetchFn: fakeFetch({}),
      timeoutMs: 50,
    });
    expect(execFn).not.toHaveBeenCalled();
    expect(report.sources[0]).toEqual({
      source: "omarchy",
      ok: false,
      note: "omarchy-models not on PATH",
    });
  });

  it("fails open on refused ports and still exits with an empty list", async () => {
    const report = await discoverLocalModels({
      whichFn: which([]),
      execFn: execOk(OMARCHY_STATUS),
      fetchFn: fakeFetch({}),
      timeoutMs: 50,
    });
    expect(report.models).toEqual([]);
    expect(report.pi).toEqual({ found: false });
    expect(report.sources).toEqual([
      { source: "omarchy", ok: false, note: "omarchy-models not on PATH" },
      { source: "ollama", ok: false, note: "connection refused (127.0.0.1:11434)" },
      { source: "lmstudio", ok: false, note: "connection refused (127.0.0.1:1234)" },
      { source: "llamacpp", ok: false, note: "connection refused (127.0.0.1:8080)" },
    ]);
  });

  it("times out a hanging source without blocking the others", async () => {
    const report = await discoverLocalModels({
      whichFn: which(["pi"]),
      execFn: execOk(OMARCHY_STATUS),
      fetchFn: fakeFetch({ ...ALL_UP, "http://127.0.0.1:1234/v1/models": "hang" }),
      timeoutMs: 30,
    });
    expect(report.sources[2]).toEqual({
      source: "lmstudio",
      ok: false,
      note: "no answer within 30 ms (127.0.0.1:1234)",
    });
    expect(report.sources[1]).toMatchObject({ source: "ollama", ok: true });
    expect(report.models.some((m) => m.source === "llamacpp")).toBe(true);
  });

  it("reports malformed JSON and wrong shapes per source", async () => {
    const report = await discoverLocalModels({
      whichFn: which(["pi", "omarchy-models"]),
      execFn: async () => ({ ok: true, stdout: "{not json" }),
      fetchFn: fakeFetch({
        "http://127.0.0.1:11434/api/tags": { body: "<html>" },
        "http://127.0.0.1:1234/v1/models": { json: { models: [] } },
        "http://127.0.0.1:8080/v1/models": { status: 500 },
      }),
      timeoutMs: 50,
    });
    expect(report.models).toEqual([]);
    expect(report.sources).toEqual([
      { source: "omarchy", ok: false, note: "malformed JSON from omarchy-models status" },
      { source: "ollama", ok: false, note: "malformed JSON from 127.0.0.1:11434" },
      { source: "lmstudio", ok: false, note: "unexpected JSON shape (no data array)" },
      { source: "llamacpp", ok: false, note: "HTTP 500 from 127.0.0.1:8080" },
    ]);
  });

  it("notes an omarchy-models timeout or failure", async () => {
    const timedOut = await discoverLocalModels({
      whichFn: which(["omarchy-models"]),
      execFn: async () => ({ ok: false, reason: "timeout" }),
      fetchFn: fakeFetch({}),
      timeoutMs: 40,
    });
    expect(timedOut.sources[0]?.note).toBe("omarchy-models status gave no answer within 40 ms");
    const failed = await discoverLocalModels({
      whichFn: which(["omarchy-models"]),
      execFn: async () => ({ ok: false, reason: "failed", detail: "exit 2" }),
      fetchFn: fakeFetch({}),
      timeoutMs: 40,
    });
    expect(failed.sources[0]?.note).toBe("omarchy-models status failed: exit 2");
  });

  it("marks every model not runnable when pi is absent", async () => {
    const report = await discoverLocalModels({
      whichFn: which(["omarchy-models"]),
      execFn: execOk(OMARCHY_STATUS),
      fetchFn: fakeFetch(ALL_UP),
      timeoutMs: 50,
    });
    expect(report.pi).toEqual({ found: false });
    expect(report.models.length).toBeGreaterThan(0);
    for (const m of report.models) expect(m.runnable).toBe(false);
    const qwen = report.models.find((m) => m.id === "omarchy:qwen3.8-27b-gufo");
    expect(qwen).toMatchObject({ state: "running", runnable: false, reason: "pi not on PATH" });
    const inkling = report.models.find((m) => m.id === "omarchy:inkling-2-mini-gufo");
    expect(inkling?.reason).toBe("Not enough memory");
  });

  it("drops an omarchy model served from another host", async () => {
    const report = await discoverLocalModels({
      whichFn: which(["pi", "omarchy-models"]),
      execFn: execOk({
        models: {
          shared: {
            kind: "text",
            recipe: "shared",
            fits: true,
            unit: "active",
            sub_state: "running",
            endpoint: "http://192.168.1.20:11436/v1",
          },
        },
      }),
      fetchFn: fakeFetch({}),
      timeoutMs: 50,
    });
    expect(report.models).toEqual([]);
    expect(report.sources[0]).toEqual({
      source: "omarchy",
      ok: true,
      note: "skipped 1 non-loopback model",
    });
  });

  it("only requests loopback URLs and never follows redirects", async () => {
    const fetchFn = fakeFetch(ALL_UP);
    await discoverLocalModels({
      whichFn: which([]),
      execFn: execOk({}),
      fetchFn,
      timeoutMs: 50,
    });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    for (const [url, init] of fetchFn.mock.calls as [string, { redirect: string }][]) {
      expect(isLoopbackUrl(url)).toBe(true);
      expect(init.redirect).toBe("manual");
    }
  });

  it("turns an unexpected throw in a dependency into a note", async () => {
    const report = await discoverLocalModels({
      whichFn: async (bin) => {
        if (bin === "omarchy-models") throw new Error("boom");
        return null;
      },
      execFn: execOk({}),
      fetchFn: fakeFetch({}),
      timeoutMs: 50,
    });
    expect(report.sources[0]).toEqual({
      source: "omarchy",
      ok: false,
      note: "probe failed: Error: boom",
    });
  });
});

describe("getLoopbackJson", () => {
  it("refuses a redirect response", async () => {
    const got = await getLoopbackJson(
      "http://127.0.0.1:1234/v1/models",
      fakeFetch({ "http://127.0.0.1:1234/v1/models": { status: 302 } }),
      50,
    );
    expect(got).toEqual({ ok: false, note: "redirect refused (HTTP 302 from 127.0.0.1:1234)" });
  });

  it("refuses a non-loopback URL without calling fetch", async () => {
    const fetchFn = fakeFetch({});
    const got = await getLoopbackJson("http://example.com/v1/models", fetchFn, 50);
    expect(got).toEqual({
      ok: false,
      note: "not a loopback address: http://example.com/v1/models",
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("isLoopbackUrl", () => {
  it("accepts 127/8, localhost and ::1 only", () => {
    expect(isLoopbackUrl("http://127.0.0.1:11434")).toBe(true);
    expect(isLoopbackUrl("http://127.1.2.3/v1")).toBe(true);
    expect(isLoopbackUrl("http://localhost:1234/v1")).toBe(true);
    expect(isLoopbackUrl("http://[::1]:8080/v1")).toBe(true);
    expect(isLoopbackUrl("http://192.168.0.2:11434")).toBe(false);
    expect(isLoopbackUrl("http://127.0.0.1.evil.com/")).toBe(false);
    expect(isLoopbackUrl("file:///etc/passwd")).toBe(false);
    expect(isLoopbackUrl("not a url")).toBe(false);
  });
});

describe("agent-kit models", () => {
  it("prints the JSON envelope and exits 0 when no source answers", async () => {
    const result = await runModelsCommand(true, {
      whichFn: which([]),
      execFn: execOk({}),
      fetchFn: fakeFetch({}),
      timeoutMs: 50,
    });
    expect(result.exitCode).toBe(0);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(["schemaVersion", "models", "sources", "pi"]);
    expect(parsed.models).toEqual([]);
  });

  it("renders a compact table with source notes", async () => {
    const report = await discoverLocalModels({
      whichFn: which(["pi", "omarchy-models"]),
      execFn: execOk(OMARCHY_STATUS),
      fetchFn: fakeFetch({ "http://127.0.0.1:11434/api/tags": { json: OLLAMA_TAGS } }),
      timeoutMs: 50,
    });
    const text = renderLocalModels(report);
    const lines = text.split("\n");
    expect(lines[0]).toMatch(/^ID\s+STATE\s+RUNNABLE\s+ENDPOINT\s+NOTE$/);
    expect(text).toMatch(
      /omarchy:qwen3\.8-27b-gufo\s+running\s+yes\s+http:\/\/127\.0\.0\.1:11436\/v1/,
    );
    expect(text).toMatch(/omarchy:inkling-2-mini-gufo\s+not-fit\s+no\s+.*Not enough memory/);
    expect(text).toContain("lmstudio: unavailable (connection refused (127.0.0.1:1234))");
    expect(text).toContain("pi: found");
    expect(renderLocalModels({ ...report, models: [], pi: { found: false } }).split("\n")[0]).toBe(
      "No local text models found.",
    );
  });

  it("is listed in the SETUP help group", () => {
    expect(CLI_HELP_GROUPS.find((g) => g.id === "setup")?.commands).toContain("models");
  });
});
