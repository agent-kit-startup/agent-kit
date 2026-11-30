import type { BackendId } from "./backends.js";
import { whichBinary } from "./backends.js";

export type RequestedBackend = "auto" | BackendId;
export type WhichFn = (bin: string) => Promise<string | null>;

/**
 * First match wins for `--backend auto`. Do not invent undocumented binaries.
 * `codex` is explicit-only (`--backend codex`): it runs on an OpenAI API key
 * by default, so `auto` never picks it and spends the operator's credits.
 * `cursor-acp` is explicit-only too: the opt-in ACP relay for Cursor, while
 * `cursor-agent` (`-p`) stays the default Cursor backend.
 * `openrouter` is explicit-only for the same reason as codex: it bills an
 * OpenRouter account through Ori, so picking it must be deliberate.
 * `local` is explicit-only in the other direction (ADR
 * 2026-11-28_local-model-backend-pi point 2): a model on this machine may not
 * finish a tick, so `auto` never picks it, and it never falls back to a paid
 * engine when pi or the model is missing.
 */
export const DETECT_ORDER: readonly BackendId[] = ["cursor-agent", "claude"];

/** Backends selectable by name only (never by `auto`). */
export const EXPLICIT_ONLY_BACKENDS: readonly BackendId[] = [
  "codex",
  "cursor-acp",
  "openrouter",
  "local",
];

export const INSTALL_HINTS: Record<BackendId, string> = {
  "cursor-agent":
    "Install the Cursor Agent CLI and ensure `cursor-agent` is on PATH (https://cursor.com/docs/cli).",
  claude:
    "Install Claude Code and ensure `claude` is on PATH (https://code.claude.com/docs/en/quickstart).",
  "cursor-acp":
    "Install the Cursor Agent CLI and ensure `cursor-agent` is on PATH (https://cursor.com/docs/cli/acp); sign in with `cursor-agent login`.",
  codex:
    "Install the Codex CLI and ensure `codex` is on PATH (https://developers.openai.com/codex/cli).",
  openrouter:
    "Install Ori and ensure `ori` is on PATH, then sign in with `ori login` (OpenRouter credentials). The kit never falls back to a first-party `claude` here: that would bill Anthropic instead of OpenRouter.",
  local:
    "Install pi (the coding agent Omarchy opens for local models) and ensure `pi` is on PATH, then pick a model from `agent-kit models` with `--model <source>:<id>`. The kit never falls back to a paid engine here.",
};

/** The binary each backend resolves on PATH (one backend per binary, except the Cursor pair). */
export const BACKEND_BIN: Record<BackendId, string> = {
  "cursor-agent": "cursor-agent",
  claude: "claude",
  codex: "codex",
  "cursor-acp": "cursor-agent",
  openrouter: "ori",
  local: "pi",
};

export function isBackendId(id: string): id is BackendId {
  return (
    id === "cursor-agent" ||
    id === "claude" ||
    id === "codex" ||
    id === "cursor-acp" ||
    id === "openrouter" ||
    id === "local"
  );
}

export function isRequestedBackend(id: string): id is RequestedBackend {
  return id === "auto" || isBackendId(id);
}

export type DetectOk = { ok: true; id: BackendId; bin: string };
export type DetectFail = { ok: false; message: string };
export type DetectResult = DetectOk | DetectFail;

export function listDetectBackendIds(): string[] {
  return ["auto", ...DETECT_ORDER, ...EXPLICIT_ONLY_BACKENDS];
}

/**
 * Resolve an installed agent CLI. `auto` picks the first binary in DETECT_ORDER.
 * GLM and other undocumented ids fail; this function never returns a stub path.
 */
export async function detectAgentBackend(
  requested: string,
  whichFn: WhichFn = whichBinary,
): Promise<DetectResult> {
  const id = requested.trim().toLowerCase();
  if (id === "glm" || id.startsWith("glm-") || id === "glm4") {
    return {
      ok: false,
      message:
        "No documented GLM CLI binary is registered. Refusing a stub that would claim to work. Use --backend auto, cursor-agent, or claude.",
    };
  }
  if (!isRequestedBackend(id)) {
    return {
      ok: false,
      message: `Unknown backend '${requested}'. Supported: ${listDetectBackendIds().join(", ")}.`,
    };
  }
  if (id === "auto") {
    for (const candidate of DETECT_ORDER) {
      const bin = await whichFn(candidate);
      if (bin) return { ok: true, id: candidate, bin };
    }
    return {
      ok: false,
      message: [
        "No agent CLI found on PATH (tried: cursor-agent, claude).",
        INSTALL_HINTS["cursor-agent"],
        INSTALL_HINTS.claude,
      ].join(" "),
    };
  }
  const bin = await whichFn(BACKEND_BIN[id]);
  if (!bin) {
    return { ok: false, message: `${BACKEND_BIN[id]} not found on PATH. ${INSTALL_HINTS[id]}` };
  }
  return { ok: true, id, bin };
}
