// dashboard/lib/guards.mjs
// Pure helpers for Mission Control snapshot redaction and serve lockdown (testable).

import { randomBytes, timingSafeEqual } from "node:crypto";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

export const DEFAULT_HOST = "127.0.0.1";
/** Env key for the opt-in LAN broadcast session token. */
export const BROADCAST_TOKEN_ENV = "MISSION_CONTROL_TOKEN";

/**
 * Opt-in editor-forward mode (ADR 2026-11-20_mission-control-cursor-extension-host,
 * accepted 2026-11-29; local-only ADR amend 2026-11-26). Set only by the Cursor
 * side panel extension's starter env and valid only with a loopback bind:
 * the Host guard accepts a loopback-literal hostname on any port (the editor's
 * asExternalUri forward may land on a different local port) and a session
 * token becomes required on loopback. Everything else stays as it is.
 */
export const EDITOR_FORWARD_ENV = "MISSION_CONTROL_EDITOR_FORWARD";
/**
 * Env key for the repo whose `.cursor/`, git, and plans Mission Control snapshots.
 * Static assets still load from the kit tree that contains `dashboard/`.
 * When unset, the snapshot root is the kit tree (parent of `dashboard/`).
 */
export const REPO_ROOT_ENV = "MISSION_CONTROL_REPO_ROOT";
/** Env keys that point at an agent-kit checkout with `dashboard/start.mjs` (consumer launch). */
export const KIT_ROOT_ENV_KEYS = Object.freeze(["MISSION_CONTROL_KIT_ROOT", "AGENT_KIT_HOME"]);
/** Minimum token length (refuse empty / weak). */
export const BROADCAST_TOKEN_MIN_LEN = 16;
/** Cookie name for same-origin broadcast auth after `?token=` boot. */
export const BROADCAST_TOKEN_COOKIE = "mc_token";

/** Default Mission Control listen port when `PORT` is unset and hashing is disabled. */
export const DEFAULT_PORT_BASE = 3333;
/**
 * Size of the stable per-workspace port window: `DEFAULT_PORT_BASE` .. base+range-1.
 * Preferred port = base + (hash(repoRoot) % range); collisions walk the ring.
 */
export const DEFAULT_PORT_RANGE = 256;

/**
 * Escape a path/string for embedding in a Perl double-quoted literal.
 * Scoped npm package paths contain `@` (e.g. `node_modules/@dadado/...`);
 * unescaped `@name` is array interpolation in Perl and strips the scope segment,
 * so macOS detach-start via `perl -e` cannot exec `dashboard/serve.mjs`.
 * @param {string} value
 * @returns {string}
 */
export function escapePerlDoubleQuoted(value) {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\$/g, "\\$")
    .replace(/@/g, "\\@");
}

/**
 * Resolve the repository root Mission Control should snapshot.
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined> | undefined} env - `undefined` falls back to `process.env`
 * @param {string} kitRoot - absolute path to the kit tree (parent of `dashboard/`)
 * @returns {string} absolute snapshot root
 */
export function resolveSnapshotRepoRoot(env, kitRoot) {
  const raw = (env ?? process.env)?.[REPO_ROOT_ENV];
  if (typeof raw === "string" && raw.trim()) {
    return resolve(raw.trim());
  }
  return resolve(kitRoot);
}

/**
 * Normalize a repo root for hashing / equality (absolute, forward slashes, no trailing slash).
 * @param {string} repoRoot
 * @returns {string}
 */
export function normalizeRepoRootKey(repoRoot) {
  if (typeof repoRoot !== "string" || !repoRoot.trim()) return "";
  let key = resolve(repoRoot.trim()).replace(/\\/g, "/");
  if (key.length > 1 && key.endsWith("/")) key = key.slice(0, -1);
  // macOS / Windows paths often differ only by case; treat as case-insensitive for port identity.
  if (process.platform === "darwin" || process.platform === "win32") {
    key = key.toLowerCase();
  }
  return key;
}

/**
 * FNV-1a 32-bit hash of the normalized repo root (stable across process restarts).
 * @param {string} repoRoot
 * @returns {number} unsigned 32-bit
 */
export function hashRepoRoot(repoRoot) {
  const key = normalizeRepoRootKey(repoRoot);
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Short hex id for log filenames (`mission-control-<id>.log`).
 * @param {string} repoRoot
 * @returns {string}
 */
export function repoRootLogId(repoRoot) {
  return hashRepoRoot(repoRoot).toString(16).padStart(8, "0").slice(0, 8);
}

/**
 * Preferred listen port for a workspace (deterministic).
 * @param {string} repoRoot
 * @param {{ base?: number, range?: number }} [opts]
 * @returns {number}
 */
export function preferredPortForRepoRoot(repoRoot, opts = {}) {
  const base = Number.isFinite(opts.base) ? opts.base : DEFAULT_PORT_BASE;
  const range = Number.isFinite(opts.range) && opts.range > 0 ? opts.range : DEFAULT_PORT_RANGE;
  return base + (hashRepoRoot(repoRoot) % range);
}

/**
 * Ordered port candidates: preferred, then +1 wrapping within [base, base+range).
 * @param {string} repoRoot
 * @param {{ base?: number, range?: number }} [opts]
 * @returns {number[]}
 */
export function portCandidatesForRepoRoot(repoRoot, opts = {}) {
  const base = Number.isFinite(opts.base) ? opts.base : DEFAULT_PORT_BASE;
  const range = Number.isFinite(opts.range) && opts.range > 0 ? opts.range : DEFAULT_PORT_RANGE;
  const preferred = preferredPortForRepoRoot(repoRoot, { base, range });
  const out = [];
  for (let i = 0; i < range; i++) {
    out.push(base + ((preferred - base + i) % range));
  }
  return out;
}

/**
 * Compare two repo roots for Mission Control identity.
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {boolean}
 */
export function sameRepoRoot(a, b) {
  if (a == null || b == null) return false;
  const ka = normalizeRepoRootKey(String(a));
  const kb = normalizeRepoRootKey(String(b));
  return Boolean(ka && kb && ka === kb);
}

/**
 * Pick a listen port for this workspace.
 *
 * - Explicit `envPort` (from `PORT`) wins: reuse if live root matches; error if foreign; start if free.
 * - Otherwise walk hash candidates; reuse matching root; skip foreign/unknown listeners (never kill them).
 *
 * @param {object} args
 * @param {string} args.repoRoot
 * @param {string | number | undefined | null} [args.envPort] - raw `PORT` env
 * @param {(port: number) => { listening: boolean, repoRoot: string | null }} args.probe
 * @param {{ base?: number, range?: number }} [args.opts]
 * @returns {{ port: number, reuse: boolean, explicit: boolean }}
 */
export function resolveMissionControlPort({ repoRoot, envPort, probe, opts = {} }) {
  const root = resolve(String(repoRoot || "").trim() || ".");
  const raw =
    envPort != null && String(envPort).trim() !== ""
      ? Number.parseInt(String(envPort), 10)
      : Number.NaN;

  if (Number.isFinite(raw) && raw > 0) {
    const info = probe(raw);
    if (!info.listening) {
      return { port: raw, reuse: false, explicit: true };
    }
    if (sameRepoRoot(info.repoRoot, root)) {
      return { port: raw, reuse: true, explicit: true };
    }
    const other = info.repoRoot ? info.repoRoot : "unknown process";
    throw new Error(
      `PORT ${raw} is already in use by ${other}. Unset PORT to auto-pick a per-workspace port, or stop that listener first. Mission Control will not kill another workspace.`,
    );
  }

  const candidates = portCandidatesForRepoRoot(root, opts);
  for (const port of candidates) {
    const info = probe(port);
    if (!info.listening) {
      return { port, reuse: false, explicit: false };
    }
    if (sameRepoRoot(info.repoRoot, root)) {
      return { port, reuse: true, explicit: false };
    }
    // Foreign or unknown listener: leave it alone, try next port.
  }

  const base = Number.isFinite(opts.base) ? opts.base : DEFAULT_PORT_BASE;
  const range = Number.isFinite(opts.range) && opts.range > 0 ? opts.range : DEFAULT_PORT_RANGE;
  throw new Error(
    `No free Mission Control port in ${base}-${base + range - 1} for ${root}. Stop an unused instance or set PORT explicitly.`,
  );
}

/**
 * Classify what holds a candidate Mission Control port, from the point of view
 * of a **broadcast** (LAN) start.
 *
 * Broadcast needs a non-loopback, token-gated listener of its own. A loopback
 * `/dashboard` for this same workspace answers `?token=…` with 200 (the query is
 * ignored when no token is required), so "same repoRoot + accepts our token" is
 * not sufficient: reuse also requires the listener to answer on a LAN address.
 * `lanReachable` may be `null`/omitted when the host has no LAN IPv4 to probe —
 * then a root + token match is accepted.
 *
 * `token-gated` means: something Mission-Control-shaped is listening but refuses
 * our token, so its owner cannot be confirmed. Like `foreign` and `unknown` it is
 * never killed and never reused.
 *
 * @param {{ listening: boolean, repoRoot?: string|null, acceptsToken?: boolean, tokenGated?: boolean, lanReachable?: boolean|null }} info
 * @param {string} repoRoot
 * @returns {"free"|"self-broadcast"|"self-other-mode"|"foreign"|"token-gated"|"unknown"}
 */
export function classifyBroadcastListener(info, repoRoot) {
  if (!info || info.listening !== true) return "free";
  const mine = sameRepoRoot(info.repoRoot, repoRoot);
  if (mine && info.acceptsToken === true) {
    return info.lanReachable === false ? "self-other-mode" : "self-broadcast";
  }
  if (mine) return "self-other-mode";
  if (info.repoRoot != null) return "foreign";
  return info.tokenGated === true ? "token-gated" : "unknown";
}

/** Operator-facing wording for each {@link classifyBroadcastListener} kind. */
const BROADCAST_LISTENER_LABELS = {
  free: "free",
  "self-broadcast": "this workspace's broadcast",
  "self-other-mode":
    "this workspace, but not a broadcast listener (loopback /dashboard, or another token)",
  foreign: "another workspace",
  "token-gated": "a token-gated Mission Control whose owner this token cannot confirm",
  unknown: "an unidentified process",
  exhausted: "no free port in this workspace's range",
};

/**
 * One honest line about who holds a port. Used by the broadcast preflight so the
 * operator is told *which* instance is in the way instead of a blind kill recipe.
 *
 * @param {string} kind
 * @param {{ port?: number | null, repoRoot?: string | null }} [info]
 * @returns {string}
 */
export function describeBroadcastListener(kind, info = {}) {
  const label = BROADCAST_LISTENER_LABELS[kind] || BROADCAST_LISTENER_LABELS.unknown;
  const owner =
    kind === "foreign" && info.repoRoot ? `another workspace (${info.repoRoot})` : label;
  return info.port == null ? owner : `${info.port}: ${owner}`;
}

/**
 * Pick a listen port for a broadcast (LAN) Mission Control instance.
 *
 * Same per-workspace candidate walk as {@link resolveMissionControlPort}, with
 * broadcast-aware reuse: only this workspace's own broadcast listener is reused.
 * Anything else on a candidate port (our loopback panel, another workspace, an
 * unidentified process) is **skipped, never killed** — that is what allows more
 * than one Mission Control instance to run at once.
 *
 * Explicit `PORT` still refuses rather than walking, so an operator who pinned a
 * port is told the truth instead of silently landing somewhere else.
 *
 * @param {object} args
 * @param {string} args.repoRoot
 * @param {string | number | undefined | null} [args.envPort] - raw `PORT` env
 * @param {(port: number) => { listening: boolean, repoRoot?: string|null, acceptsToken?: boolean, tokenGated?: boolean, lanReachable?: boolean|null }} args.probe
 * @param {{ base?: number, range?: number }} [args.opts]
 * @returns {{ port: number, reuse: boolean, explicit: boolean, skipped: Array<{ port: number, kind: string, repoRoot: string | null }> }}
 */
export function resolveBroadcastPort({ repoRoot, envPort, probe, opts = {} }) {
  const root = resolve(String(repoRoot || "").trim() || ".");
  const raw =
    envPort != null && String(envPort).trim() !== ""
      ? Number.parseInt(String(envPort), 10)
      : Number.NaN;
  /** @type {Array<{ port: number, kind: string, repoRoot: string | null }>} */
  const skipped = [];

  if (Number.isFinite(raw) && raw > 0) {
    const info = probe(raw) || { listening: false };
    const kind = classifyBroadcastListener(info, root);
    if (kind === "free") return { port: raw, reuse: false, explicit: true, skipped };
    if (kind === "self-broadcast") return { port: raw, reuse: true, explicit: true, skipped };
    const owner = info.repoRoot ? String(info.repoRoot) : null;
    skipped.push({ port: raw, kind, repoRoot: owner });
    const detail =
      kind === "self-other-mode"
        ? "it is this workspace's Mission Control but not a broadcast listener (loopback /dashboard, or a different MISSION_CONTROL_TOKEN)"
        : kind === "foreign"
          ? `it is Mission Control for ${owner}, and broadcast never touches another workspace`
          : kind === "token-gated"
            ? "a token-gated Mission Control is there whose owner this token cannot confirm, so it is left alone"
            : "an unidentified process is there, so it is left alone";
    const err = new Error(
      `PORT ${raw} is not available for broadcast: ${detail}. Unset PORT to let broadcast pick a free per-workspace port instead.`,
    );
    Object.assign(err, {
      broadcast: { port: raw, kind, repoRoot: owner, explicit: true, skipped },
    });
    throw err;
  }

  for (const port of portCandidatesForRepoRoot(root, opts)) {
    const info = probe(port) || { listening: false };
    const kind = classifyBroadcastListener(info, root);
    if (kind === "free") return { port, reuse: false, explicit: false, skipped };
    if (kind === "self-broadcast") return { port, reuse: true, explicit: false, skipped };
    skipped.push({ port, kind, repoRoot: info.repoRoot ? String(info.repoRoot) : null });
  }

  const base = Number.isFinite(opts.base) ? opts.base : DEFAULT_PORT_BASE;
  const range = Number.isFinite(opts.range) && opts.range > 0 ? opts.range : DEFAULT_PORT_RANGE;
  const err = new Error(
    `No free Mission Control broadcast port in ${base}-${base + range - 1} for ${root}. Stop one of your own unused instances, or set PORT to a free port.`,
  );
  Object.assign(err, {
    broadcast: { port: null, kind: "exhausted", repoRoot: null, explicit: false, skipped },
  });
  throw err;
}

export const MAX_STRING = {
  branch: 64,
  lastCommit: 120,
  terminalCwd: 200,
  terminalCommand: 120,
  processCommand: 80,
};

export const MAX_GIT_FILES = 50;
export const MAX_GIT_PATH = 240;

/** Repo-relative path safe to join onto a trusted root (no traversal / schemes). */
export function isSafeRepoRelativePath(relPath) {
  if (typeof relPath !== "string") return false;
  const p = relPath.trim().replace(/\\/g, "/");
  if (!p || p.length > MAX_GIT_PATH) return false;
  if (p.startsWith("/") || /^[A-Za-z]:\//.test(p)) return false;
  if (p.includes("\0") || p.includes("://")) return false;
  const parts = p.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return false;
  return true;
}

export function resolveBindHost(envHost) {
  return envHost || DEFAULT_HOST;
}

/**
 * True when the listen host is loopback (not a LAN / all-interfaces bind).
 * @param {string | undefined | null} host
 */
export function isLoopbackBindHost(host) {
  if (!host || typeof host !== "string") return true;
  const h = host.trim().toLowerCase();
  return h === DEFAULT_HOST || h === "localhost" || h === "::1";
}

/**
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeAuthToken(raw) {
  if (raw == null) return "";
  return String(raw).trim();
}

/**
 * @param {unknown} token
 */
export function isValidBroadcastToken(token) {
  return normalizeAuthToken(token).length >= BROADCAST_TOKEN_MIN_LEN;
}

/** Cryptographically random token suitable for MISSION_CONTROL_TOKEN. */
export function generateBroadcastToken() {
  return randomBytes(24).toString("base64url");
}

/**
 * Timing-safe equality for UTF-8 token strings.
 * @param {unknown} a
 * @param {unknown} b
 */
export function tokensMatch(a, b) {
  const left = Buffer.from(normalizeAuthToken(a), "utf8");
  const right = Buffer.from(normalizeAuthToken(b), "utf8");
  if (left.length === 0 || right.length === 0) return false;
  if (left.length !== right.length) {
    const pad = Buffer.alloc(left.length || 1);
    timingSafeEqual(pad, pad);
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * Resolve bind + token gate for Mission Control serve.
 * Non-loopback bind requires a valid MISSION_CONTROL_TOKEN (no warn-only 0.0.0.0).
 * Editor-forward mode (MISSION_CONTROL_EDITOR_FORWARD=1) is valid only with a
 * loopback bind and makes the session token required on loopback: through the
 * editor's forward every request arrives from 127.0.0.1, so a loopback socket
 * stops identifying the operator (ADR 2026-11-20 point 4).
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined> | undefined} env - `undefined` falls back to `process.env`
 * @returns
 *   | { ok: true, host: string, tokenRequired: boolean, token: string | null, broadcast: boolean, editorForward: boolean }
 *   | { ok: false, error: string }
 */
export function resolveBroadcastAuth(env = process.env) {
  const host = resolveBindHost(env?.HOST);
  const loopback = isLoopbackBindHost(host);
  const token = normalizeAuthToken(env?.[BROADCAST_TOKEN_ENV]);
  const editorForward = env?.[EDITOR_FORWARD_ENV] === "1";
  if (!loopback) {
    if (editorForward) {
      return {
        ok: false,
        error: `${EDITOR_FORWARD_ENV} requires a loopback bind (got ${host}); it only covers the editor's own asExternalUri forward.`,
      };
    }
    if (!isValidBroadcastToken(token)) {
      return {
        ok: false,
        error: `Non-loopback bind (${host}) requires ${BROADCAST_TOKEN_ENV} (min ${BROADCAST_TOKEN_MIN_LEN} chars). Use /dashboard-broadcast or agent-kit dashboard-broadcast.`,
      };
    }
    return { ok: true, host, tokenRequired: true, token, broadcast: true, editorForward: false };
  }
  if (editorForward) {
    if (!isValidBroadcastToken(token)) {
      return {
        ok: false,
        error: `Loopback bind with ${EDITOR_FORWARD_ENV}=1 requires ${BROADCAST_TOKEN_ENV} (min ${BROADCAST_TOKEN_MIN_LEN} chars); through the editor's forward a loopback socket no longer identifies the operator.`,
      };
    }
    return { ok: true, host, tokenRequired: true, token, broadcast: false, editorForward: true };
  }
  return {
    ok: true,
    host,
    tokenRequired: false,
    token: null,
    broadcast: false,
    editorForward: false,
  };
}

/**
 * Extract session token from Authorization, header, query, or cookie.
 * @param {{ headers?: Record<string, string | string[] | undefined> }} req
 * @param {URL} url
 */
export function extractRequestToken(req, url) {
  const headers = req?.headers || {};
  const authRaw = headers.authorization;
  const auth = Array.isArray(authRaw) ? authRaw[0] : authRaw;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const hdrRaw = headers["x-mission-control-token"];
  const hdr = Array.isArray(hdrRaw) ? hdrRaw[0] : hdrRaw;
  if (typeof hdr === "string" && hdr.trim()) return hdr.trim();

  const q = url?.searchParams?.get("token");
  if (q) return q.trim();

  const cookieRaw = headers.cookie;
  const cookie = Array.isArray(cookieRaw) ? cookieRaw[0] : cookieRaw;
  if (typeof cookie === "string") {
    const m = new RegExp(`(?:^|;\\s*)${BROADCAST_TOKEN_COOKIE}=([^;]+)`).exec(cookie);
    if (m?.[1]) {
      try {
        return decodeURIComponent(m[1].trim());
      } catch {
        return m[1].trim();
      }
    }
  }
  return "";
}

/**
 * Authorize a Mission Control HTTP request when token gate is on.
 * @param {{ headers?: Record<string, string | string[] | undefined> }} req
 * @param {URL} url
 * @param {{ tokenRequired: boolean, expectedToken: string | null }} opts
 */
export function authorizeMissionControlRequest(req, url, opts) {
  if (!opts?.tokenRequired) return { ok: true, viaQuery: false };
  const expected = normalizeAuthToken(opts.expectedToken);
  if (!isValidBroadcastToken(expected)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  const provided = extractRequestToken(req, url);
  if (!tokensMatch(provided, expected)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  const viaQuery = Boolean(url?.searchParams?.get("token"));
  return { ok: true, viaQuery };
}

/**
 * Set-Cookie header value for broadcast token (HttpOnly, SameSite=Strict).
 * @param {string} token
 */
export function broadcastAuthCookieHeader(token) {
  const t = normalizeAuthToken(token);
  return `${BROADCAST_TOKEN_COOKIE}=${encodeURIComponent(t)}; Path=/; HttpOnly; SameSite=Strict`;
}

/**
 * Non-internal IPv4 addresses for printing LAN URLs (excludes loopback).
 * @returns {string[]}
 */
export function listLanIPv4Addresses() {
  const nets = networkInterfaces();
  const out = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      const family = net.family;
      const v4 = family === "IPv4" || family === 4;
      if (!v4 || net.internal) continue;
      if (net.address && !out.includes(net.address)) out.push(net.address);
    }
  }
  return out;
}

export function truncateStr(value, maxLen) {
  if (value == null) return value;
  const s = String(value);
  return s.length <= maxLen ? s : `${s.slice(0, maxLen)}…`;
}

/** Parse `git status --short` into bounded file entries (paths only, no contents). */
export function parseGitStatusShort(output) {
  if (!output || !String(output).trim()) {
    return { files: [], total: 0, truncated: false };
  }
  const lines = String(output)
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.trim().length > 0);
  const files = [];
  let truncated = false;

  for (const line of lines) {
    if (files.length >= MAX_GIT_FILES) {
      truncated = true;
      break;
    }
    if (line.length < 3) continue;

    const status = line.slice(0, 2);
    const rest = line.slice(2).trimStart();
    if (!rest) continue;

    let path = rest;
    let oldPath = null;
    if (rest.includes(" -> ")) {
      const arrowIdx = rest.indexOf(" -> ");
      oldPath = rest.slice(0, arrowIdx).trim();
      path = rest.slice(arrowIdx + 4).trim() || oldPath;
    }

    const untracked = status === "??" || status[0] === "?" || status[1] === "?";
    const staged = !untracked && status[0] !== " " && status[0] !== "?";
    const unstaged = !untracked && status[1] !== " " && status[1] !== "?";

    const entry = {
      path: truncateStr(path, MAX_GIT_PATH),
      status,
      staged,
      unstaged,
      untracked,
    };
    if (oldPath) {
      entry.oldPath = truncateStr(oldPath, MAX_GIT_PATH);
      entry.renamed =
        status[0] === "R" || status[1] === "R" || status[0] === "C" || status[1] === "C";
    }

    files.push(entry);
  }

  return { files, total: lines.length, truncated };
}

/** Repo-relative path for session prefs written by Mission Control Config. */
export const CONTEXT_CONFIG_REL = ".cursor/context/config.json";

/** Builtin Agent Persona ids accepted by the Config write API. */
export const CONFIG_PERSONA_IDS = Object.freeze(["autopilot", "night-shift", "ghost-runner"]);

/** Mode keys under agentPersona.modes that Config may edit. */
export const CONFIG_PERSONA_MODES = Object.freeze(["continue-plan", "run-plan", "cli-run-plan"]);

/** Allowed externalPlanReview.backend values. */
export const CONFIG_REVIEW_BACKENDS = Object.freeze(["auto", "claude", "cursor"]);

/** Named reviewer / advisor / implementer model id (no secrets). */
const REVIEW_MODEL_ID = /^[A-Za-z0-9._:+-]{1,64}$/;

/** Allowed externalPlanReview.mode values (audits arming path). */
export const CONFIG_REVIEW_MODES = Object.freeze(["paste", "autonomous"]);

/** Allowed externalPlanReview.preflight values (audits pre-flight on plan-run commands). */
export const CONFIG_REVIEW_PREFLIGHT = Object.freeze(["off", "warn", "block"]);

/**
 * Per-backend role capabilities (docs/model-roles-capability-matrix.md).
 * Mirror of ROLE_CAPABILITIES in packages/cli/src/plan-loop/model-roles.ts;
 * a parity test keeps the two equal.
 */
export const ROLE_CAPABILITIES = Object.freeze({
  claude: Object.freeze({ workerModel: true, subworkerModel: true, reviewer: true }),
  "cursor-agent": Object.freeze({ workerModel: true, subworkerModel: false, reviewer: true }),
  codex: Object.freeze({ workerModel: true, subworkerModel: false, reviewer: false }),
  openrouter: Object.freeze({ workerModel: true, subworkerModel: false, reviewer: false }),
  "cursor-acp": Object.freeze({ workerModel: false, subworkerModel: false, reviewer: false }),
  local: Object.freeze({ workerModel: true, subworkerModel: false, reviewer: false }),
});

/** roles.worker.backend values: auto plus every kit backend id. */
export const CONFIG_ROLE_WORKER_BACKENDS = Object.freeze([
  "auto",
  ...Object.keys(ROLE_CAPABILITIES),
]);

/** roles.reviewer.backend values (kit ids; the audits launcher's `cursor` is `cursor-agent`). */
export const CONFIG_ROLE_REVIEWER_BACKENDS = Object.freeze(["auto", "claude", "cursor-agent"]);

/** roles.reviewer.scope values. */
export const CONFIG_ROLE_REVIEWER_SCOPES = Object.freeze(["off", "tick", "plan"]);

/** Role model id: aliases, full ids, OpenRouter vendor/model, Cursor [k=v] parameters. */
export const ROLE_MODEL_ID = /^[A-Za-z0-9._:/+=,[\]-]{1,128}$/;

/** roles.subworker.byWorkerType keys (plan worker_type values). */
const ROLE_WORKER_TYPE_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/**
 * Validate one `roles` write. `null` clears a field. Values the capability
 * matrix marks unsupported are rejected when the same write pins the backend.
 * @param {unknown} roles
 * @returns {{ ok: true, patch: Record<string, unknown> } | { ok: false, error: string }}
 */
export function validateRolesPatch(roles) {
  if (!roles || typeof roles !== "object" || Array.isArray(roles)) {
    return { ok: false, error: "roles must be an object" };
  }
  for (const key of Object.keys(roles)) {
    if (!["worker", "subworker", "reviewer"].includes(key)) {
      return { ok: false, error: `unknown roles key: ${key}` };
    }
  }
  /** @param {unknown} v @param {string} where */
  const model = (v, where) => {
    if (v === null || v === "") return { ok: true, value: null };
    if (typeof v !== "string" || !ROLE_MODEL_ID.test(v.trim())) {
      return { ok: false, error: `${where} must be a model id` };
    }
    return { ok: true, value: v.trim() };
  };
  /** @type {Record<string, Record<string, unknown>>} */
  const patch = {};
  /** @type {string | null | undefined} */
  let workerBackend;
  if ("worker" in roles) {
    const w = roles.worker;
    if (!w || typeof w !== "object" || Array.isArray(w)) {
      return { ok: false, error: "roles.worker must be an object" };
    }
    /** @type {Record<string, unknown>} */
    const wp = {};
    for (const key of Object.keys(w)) {
      if (key !== "backend" && key !== "model") {
        return { ok: false, error: `unknown roles.worker key: ${key}` };
      }
    }
    if ("backend" in w) {
      if (w.backend === null || w.backend === "") {
        wp.backend = null;
      } else if (
        typeof w.backend !== "string" ||
        !CONFIG_ROLE_WORKER_BACKENDS.includes(w.backend)
      ) {
        return {
          ok: false,
          error: `roles.worker.backend must be one of: ${CONFIG_ROLE_WORKER_BACKENDS.join(", ")}`,
        };
      } else {
        wp.backend = w.backend;
      }
      workerBackend = /** @type {string | null} */ (wp.backend);
    }
    if ("model" in w) {
      const m = model(w.model, "roles.worker.model");
      if (!m.ok) return { ok: false, error: m.error };
      if (
        m.value &&
        workerBackend &&
        workerBackend !== "auto" &&
        !ROLE_CAPABILITIES[workerBackend].workerModel
      ) {
        return {
          ok: false,
          error: `roles.worker.model is not supported on ${workerBackend} (capability matrix)`,
        };
      }
      wp.model = m.value;
    }
    patch.worker = wp;
  }
  if ("subworker" in roles) {
    const s = roles.subworker;
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      return { ok: false, error: "roles.subworker must be an object" };
    }
    /** @type {Record<string, unknown>} */
    const sp = {};
    for (const key of Object.keys(s)) {
      if (key !== "model" && key !== "byWorkerType") {
        return { ok: false, error: `unknown roles.subworker key: ${key}` };
      }
    }
    let anyModel = false;
    if ("model" in s) {
      const m = model(s.model, "roles.subworker.model");
      if (!m.ok) return { ok: false, error: m.error };
      sp.model = m.value;
      if (m.value && m.value !== "auto") anyModel = true;
    }
    if ("byWorkerType" in s) {
      const map = s.byWorkerType;
      if (map === null) {
        sp.byWorkerType = null;
      } else if (!map || typeof map !== "object" || Array.isArray(map)) {
        return { ok: false, error: "roles.subworker.byWorkerType must be an object" };
      } else {
        /** @type {Record<string, string | null>} */
        const mp = {};
        for (const [type, value] of Object.entries(map)) {
          if (!ROLE_WORKER_TYPE_KEY.test(type)) {
            return {
              ok: false,
              error: `roles.subworker.byWorkerType key ${type} is not a worker_type`,
            };
          }
          const m = model(value, `roles.subworker.byWorkerType.${type}`);
          if (!m.ok) return { ok: false, error: m.error };
          mp[type] = m.value;
          if (m.value) anyModel = true;
        }
        sp.byWorkerType = mp;
      }
    }
    if (
      anyModel &&
      workerBackend &&
      workerBackend !== "auto" &&
      !ROLE_CAPABILITIES[workerBackend].subworkerModel
    ) {
      return {
        ok: false,
        error: `roles.subworker model is not supported on ${workerBackend} (capability matrix)`,
      };
    }
    patch.subworker = sp;
  }
  if ("reviewer" in roles) {
    const r = roles.reviewer;
    if (!r || typeof r !== "object" || Array.isArray(r)) {
      return { ok: false, error: "roles.reviewer must be an object" };
    }
    /** @type {Record<string, unknown>} */
    const rp = {};
    for (const key of Object.keys(r)) {
      if (!["enabled", "scope", "backend", "model", "advisorModel"].includes(key)) {
        return { ok: false, error: `unknown roles.reviewer key: ${key}` };
      }
    }
    if ("enabled" in r) {
      if (r.enabled !== null && typeof r.enabled !== "boolean") {
        return { ok: false, error: "roles.reviewer.enabled must be boolean" };
      }
      rp.enabled = r.enabled;
    }
    if ("scope" in r) {
      if (r.scope !== null && !CONFIG_ROLE_REVIEWER_SCOPES.includes(r.scope)) {
        return { ok: false, error: "roles.reviewer.scope must be off, tick, or plan" };
      }
      rp.scope = r.scope;
    }
    if ("backend" in r) {
      if (r.backend !== null && !CONFIG_ROLE_REVIEWER_BACKENDS.includes(r.backend)) {
        return { ok: false, error: "roles.reviewer.backend must be auto, claude, or cursor-agent" };
      }
      rp.backend = r.backend;
    }
    for (const key of ["model", "advisorModel"]) {
      if (key in r) {
        const m = model(r[key], `roles.reviewer.${key}`);
        if (!m.ok) return { ok: false, error: m.error };
        rp[key] = m.value;
      }
    }
    patch.reviewer = rp;
  }
  return { ok: true, patch };
}

/**
 * Merge a validated roles patch: per role, `null` deletes the field, `byWorkerType`
 * replaces the whole map, and empty roles drop out.
 * @param {unknown} existing
 * @param {Record<string, Record<string, unknown>>} patch
 */
export function mergeRoles(existing, patch) {
  /** @type {Record<string, Record<string, unknown>>} */
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? /** @type {any} */ ({ ...existing })
      : {};
  for (const [role, fields] of Object.entries(patch)) {
    const prevRaw = base[role];
    /** @type {Record<string, unknown>} */
    const next =
      prevRaw && typeof prevRaw === "object" && !Array.isArray(prevRaw) ? { ...prevRaw } : {};
    for (const [key, value] of Object.entries(fields)) {
      if (value === null) {
        delete next[key];
      } else if (key === "byWorkerType" && value && typeof value === "object") {
        // The map is replaced as a whole (the Config tab sends the full map);
        // null entries are dropped and an empty map clears the field.
        /** @type {Record<string, unknown>} */
        const map = {};
        for (const [type, m] of Object.entries(value)) {
          if (m !== null) map[type] = m;
        }
        if (Object.keys(map).length > 0) next.byWorkerType = map;
        else delete next.byWorkerType;
      } else {
        next[key] = value;
      }
    }
    if (Object.keys(next).length > 0) base[role] = next;
    else delete base[role];
  }
  return base;
}

/**
 * UI-safe copy of `roles` (strings truncated, unknown keys dropped).
 * @param {unknown} raw
 */
export function allowlistRoles(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  /** @type {Record<string, Record<string, unknown>>} */
  const out = {};
  const src = /** @type {Record<string, any>} */ (raw);
  const str = (/** @type {unknown} */ v, /** @type {number} */ n) =>
    typeof v === "string" ? truncateStr(v, n) : undefined;
  if (src.worker && typeof src.worker === "object") {
    const w = {};
    const b = str(src.worker.backend, 32);
    const m = str(src.worker.model, 128);
    if (b) w.backend = b;
    if (m) w.model = m;
    out.worker = w;
  }
  if (src.subworker && typeof src.subworker === "object") {
    const s = {};
    const m = str(src.subworker.model, 128);
    if (m) s.model = m;
    if (src.subworker.byWorkerType && typeof src.subworker.byWorkerType === "object") {
      /** @type {Record<string, string>} */
      const map = {};
      for (const [type, value] of Object.entries(src.subworker.byWorkerType).slice(0, 64)) {
        const v = str(value, 128);
        if (v) map[truncateStr(type, 64)] = v;
      }
      s.byWorkerType = map;
    }
    out.subworker = s;
  }
  if (src.reviewer && typeof src.reviewer === "object") {
    const r = {};
    if (typeof src.reviewer.enabled === "boolean") r.enabled = src.reviewer.enabled;
    for (const [key, n] of [
      ["scope", 16],
      ["backend", 32],
      ["model", 128],
      ["advisorModel", 128],
    ]) {
      const v = str(src.reviewer[key], n);
      if (v) r[key] = v;
    }
    out.reviewer = r;
  }
  return out;
}

/**
 * True when the remote address is loopback (IPv4, IPv6, or IPv4-mapped IPv6).
 * @param {string | undefined | null} addr
 */
export function isLoopbackAddress(addr) {
  if (!addr || typeof addr !== "string") return false;
  const a = addr.trim().toLowerCase();
  if (a === "127.0.0.1" || a === "::1" || a === "localhost") return true;
  if (a.startsWith("::ffff:")) {
    const v4 = a.slice("::ffff:".length);
    return v4 === "127.0.0.1" || v4.startsWith("127.");
  }
  return a.startsWith("127.");
}

/**
 * Resolve and lock the session config path under repoRoot.
 * @param {string} repoRoot
 * @param {{ existsSync?: Function, realpathSync?: Function, mkdirSync?: Function }} [fsHooks]
 * @returns {{ ok: true, path: string } | { ok: false, error: string }}
 */
export function resolveContextConfigPath(repoRoot, fsHooks = {}) {
  const exists = fsHooks.existsSync;
  const realpath = fsHooks.realpathSync;
  const mkdir = fsHooks.mkdirSync;
  if (typeof repoRoot !== "string" || !repoRoot) {
    return { ok: false, error: "invalid repo root" };
  }
  const abs = resolve(repoRoot, CONTEXT_CONFIG_REL);
  const contextDir = resolve(repoRoot, ".cursor", "context");
  const absNorm = abs.replace(/\\/g, "/");
  if (!absNorm.endsWith("/.cursor/context/config.json")) {
    return { ok: false, error: "path escape" };
  }
  try {
    if (typeof mkdir === "function" && typeof exists === "function" && !exists(contextDir)) {
      mkdir(contextDir, { recursive: true });
    }
    if (typeof realpath === "function" && typeof exists === "function" && exists(abs)) {
      const fileReal = String(realpath(abs)).replace(/\\/g, "/");
      const rootReal = String(realpath(repoRoot)).replace(/\\/g, "/");
      if (!fileReal.startsWith(`${rootReal}/`)) {
        return { ok: false, error: "path escape" };
      }
      if (!fileReal.endsWith("/.cursor/context/config.json")) {
        return { ok: false, error: "path escape" };
      }
      return { ok: true, path: realpath(abs) };
    }
  } catch {
    return { ok: false, error: "path escape" };
  }
  return { ok: true, path: abs };
}

/**
 * Validate a Config write body. Unknown top-level keys are rejected.
 * @param {unknown} body
 * @returns {{ ok: true, patch: object } | { ok: false, error: string }}
 */
export function validateConfigWriteBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "body must be a JSON object" };
  }
  const allowedTop = new Set([
    "autoHandoff",
    "interTickCooldownMs",
    "externalPlanReview",
    "fieldReportReviewCadence",
    "agentPersona",
    "updateCheck",
    "roles",
  ]);
  for (const key of Object.keys(body)) {
    if (!allowedTop.has(key)) {
      return { ok: false, error: `unknown key: ${key}` };
    }
  }

  /** @type {Record<string, unknown>} */
  const patch = {};

  if ("autoHandoff" in body) {
    if (typeof body.autoHandoff !== "boolean") {
      return { ok: false, error: "autoHandoff must be boolean" };
    }
    patch.autoHandoff = body.autoHandoff;
  }

  if ("interTickCooldownMs" in body) {
    const n = body.interTickCooldownMs;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 3_600_000) {
      return { ok: false, error: "interTickCooldownMs must be an integer 0..3600000" };
    }
    patch.interTickCooldownMs = n;
  }

  if ("fieldReportReviewCadence" in body) {
    const frc = body.fieldReportReviewCadence;
    if (!frc || typeof frc !== "object" || Array.isArray(frc)) {
      return { ok: false, error: "fieldReportReviewCadence must be an object" };
    }
    const frcAllowed = new Set(["enabled", "tickThreshold"]);
    for (const key of Object.keys(frc)) {
      if (!frcAllowed.has(key)) {
        return { ok: false, error: `unknown fieldReportReviewCadence key: ${key}` };
      }
    }
    /** @type {Record<string, unknown>} */
    const frcPatch = {};
    if ("enabled" in frc) {
      if (typeof frc.enabled !== "boolean") {
        return { ok: false, error: "fieldReportReviewCadence.enabled must be boolean" };
      }
      frcPatch.enabled = frc.enabled;
    }
    if ("tickThreshold" in frc) {
      const n = frc.tickThreshold;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 100) {
        return {
          ok: false,
          error: "fieldReportReviewCadence.tickThreshold must be an integer 1..100",
        };
      }
      frcPatch.tickThreshold = n;
    }
    if (Object.keys(frcPatch).length > 0) {
      patch.fieldReportReviewCadence = frcPatch;
    }
  }

  if ("externalPlanReview" in body) {
    const epr = body.externalPlanReview;
    if (!epr || typeof epr !== "object" || Array.isArray(epr)) {
      return { ok: false, error: "externalPlanReview must be an object" };
    }
    const eprAllowed = new Set([
      "enabled",
      "backend",
      "reviewerModel",
      "advisorModel",
      "waitSliceSeconds",
      "waitTimeoutSeconds",
      "autoRemediate",
      "offerOnExhausted",
      "mode",
      "midBatchAudits",
      "preflight",
    ]);
    for (const key of Object.keys(epr)) {
      if (!eprAllowed.has(key)) {
        return { ok: false, error: `unknown externalPlanReview key: ${key}` };
      }
    }
    /** @type {Record<string, unknown>} */
    const eprPatch = {};
    if ("enabled" in epr) {
      if (typeof epr.enabled !== "boolean") {
        return { ok: false, error: "externalPlanReview.enabled must be boolean" };
      }
      eprPatch.enabled = epr.enabled;
    }
    if ("backend" in epr) {
      if (typeof epr.backend !== "string" || !CONFIG_REVIEW_BACKENDS.includes(epr.backend)) {
        return { ok: false, error: "externalPlanReview.backend must be auto, claude, or cursor" };
      }
      eprPatch.backend = epr.backend;
    }
    if ("reviewerModel" in epr) {
      if (
        typeof epr.reviewerModel !== "string" ||
        !REVIEW_MODEL_ID.test(epr.reviewerModel.trim())
      ) {
        return { ok: false, error: "externalPlanReview.reviewerModel must be a model id" };
      }
      eprPatch.reviewerModel = epr.reviewerModel.trim();
    }
    if ("advisorModel" in epr) {
      if (typeof epr.advisorModel !== "string" || !REVIEW_MODEL_ID.test(epr.advisorModel.trim())) {
        return { ok: false, error: "externalPlanReview.advisorModel must be a model id" };
      }
      eprPatch.advisorModel = epr.advisorModel.trim();
    }
    if ("waitSliceSeconds" in epr) {
      const n = epr.waitSliceSeconds;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 3600) {
        return {
          ok: false,
          error: "externalPlanReview.waitSliceSeconds must be an integer 1..3600",
        };
      }
      eprPatch.waitSliceSeconds = n;
    }
    if ("waitTimeoutSeconds" in epr) {
      const n = epr.waitTimeoutSeconds;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 86400) {
        return {
          ok: false,
          error: "externalPlanReview.waitTimeoutSeconds must be an integer 1..86400",
        };
      }
      eprPatch.waitTimeoutSeconds = n;
    }
    if ("autoRemediate" in epr) {
      if (typeof epr.autoRemediate !== "boolean") {
        return { ok: false, error: "externalPlanReview.autoRemediate must be boolean" };
      }
      eprPatch.autoRemediate = epr.autoRemediate;
    }
    if ("offerOnExhausted" in epr) {
      if (typeof epr.offerOnExhausted !== "boolean") {
        return { ok: false, error: "externalPlanReview.offerOnExhausted must be boolean" };
      }
      eprPatch.offerOnExhausted = epr.offerOnExhausted;
    }
    if ("mode" in epr) {
      if (typeof epr.mode !== "string" || !CONFIG_REVIEW_MODES.includes(epr.mode)) {
        return { ok: false, error: "externalPlanReview.mode must be paste or autonomous" };
      }
      eprPatch.mode = epr.mode;
    }
    if ("midBatchAudits" in epr) {
      if (typeof epr.midBatchAudits !== "boolean") {
        return { ok: false, error: "externalPlanReview.midBatchAudits must be boolean" };
      }
      eprPatch.midBatchAudits = epr.midBatchAudits;
    }
    if ("preflight" in epr) {
      if (typeof epr.preflight !== "string" || !CONFIG_REVIEW_PREFLIGHT.includes(epr.preflight)) {
        return { ok: false, error: "externalPlanReview.preflight must be off, warn, or block" };
      }
      eprPatch.preflight = epr.preflight;
    }
    if (Object.keys(eprPatch).length > 0) {
      patch.externalPlanReview = eprPatch;
    }
  }

  if ("agentPersona" in body) {
    const ap = body.agentPersona;
    if (!ap || typeof ap !== "object" || Array.isArray(ap)) {
      return { ok: false, error: "agentPersona must be an object" };
    }
    const apAllowed = new Set(["default", "modes"]);
    for (const key of Object.keys(ap)) {
      if (!apAllowed.has(key)) {
        return { ok: false, error: `unknown agentPersona key: ${key}` };
      }
    }
    /** @type {Record<string, unknown>} */
    const apPatch = {};
    if ("default" in ap) {
      if (typeof ap.default !== "string" || !CONFIG_PERSONA_IDS.includes(ap.default)) {
        return { ok: false, error: "agentPersona.default must be a builtin persona id" };
      }
      apPatch.default = ap.default;
    }
    if ("modes" in ap) {
      const modes = ap.modes;
      if (!modes || typeof modes !== "object" || Array.isArray(modes)) {
        return { ok: false, error: "agentPersona.modes must be an object" };
      }
      /** @type {Record<string, string | null>} */
      const modesPatch = {};
      for (const [mode, persona] of Object.entries(modes)) {
        if (!CONFIG_PERSONA_MODES.includes(mode)) {
          return { ok: false, error: `unknown agentPersona.modes key: ${mode}` };
        }
        // null clears an existing mode override (Inherit default).
        if (persona === null) {
          modesPatch[mode] = null;
          continue;
        }
        if (typeof persona !== "string" || !CONFIG_PERSONA_IDS.includes(persona)) {
          return { ok: false, error: `agentPersona.modes.${mode} must be a builtin persona id` };
        }
        modesPatch[mode] = persona;
      }
      if (Object.keys(modesPatch).length > 0) {
        apPatch.modes = modesPatch;
      }
    }
    if (Object.keys(apPatch).length > 0) {
      patch.agentPersona = apPatch;
    }
  }

  if ("updateCheck" in body) {
    const uc = body.updateCheck;
    if (!uc || typeof uc !== "object" || Array.isArray(uc)) {
      return { ok: false, error: "updateCheck must be an object" };
    }
    // lastCheckedAt is stamped by CLI/hooks; updateApply.auto is never writable via MC.
    const ucAllowed = new Set(["enabled", "intervalDays"]);
    for (const key of Object.keys(uc)) {
      if (!ucAllowed.has(key)) {
        return { ok: false, error: `unknown updateCheck key: ${key}` };
      }
    }
    /** @type {Record<string, unknown>} */
    const ucPatch = {};
    if ("enabled" in uc) {
      if (typeof uc.enabled !== "boolean") {
        return { ok: false, error: "updateCheck.enabled must be boolean" };
      }
      ucPatch.enabled = uc.enabled;
    }
    if ("intervalDays" in uc) {
      const n = uc.intervalDays;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 365) {
        return { ok: false, error: "updateCheck.intervalDays must be an integer 1..365" };
      }
      ucPatch.intervalDays = n;
    }
    if (Object.keys(ucPatch).length > 0) {
      patch.updateCheck = ucPatch;
    }
  }

  if ("roles" in body) {
    const roles = validateRolesPatch(body.roles);
    if (!roles.ok) return roles;
    if (Object.keys(roles.patch).length > 0) patch.roles = roles.patch;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: "no editable fields in body" };
  }
  return { ok: true, patch };
}

/**
 * Merge an allowlisted patch into existing config without wiping other nests.
 * @param {object} existing
 * @param {object} patch
 */
export function mergeConfigAllowlist(existing, patch) {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing) ? { ...existing } : {};
  if ("autoHandoff" in patch) base.autoHandoff = patch.autoHandoff;
  if ("interTickCooldownMs" in patch) base.interTickCooldownMs = patch.interTickCooldownMs;
  if (patch.fieldReportReviewCadence && typeof patch.fieldReportReviewCadence === "object") {
    const prev =
      base.fieldReportReviewCadence && typeof base.fieldReportReviewCadence === "object"
        ? { ...base.fieldReportReviewCadence }
        : {};
    base.fieldReportReviewCadence = { ...prev, ...patch.fieldReportReviewCadence };
  }
  if (patch.externalPlanReview && typeof patch.externalPlanReview === "object") {
    const prev =
      base.externalPlanReview && typeof base.externalPlanReview === "object"
        ? { ...base.externalPlanReview }
        : {};
    base.externalPlanReview = { ...prev, ...patch.externalPlanReview };
  }
  if (patch.agentPersona && typeof patch.agentPersona === "object") {
    const prev =
      base.agentPersona && typeof base.agentPersona === "object" ? { ...base.agentPersona } : {};
    const next = { ...prev };
    if ("default" in patch.agentPersona) next.default = patch.agentPersona.default;
    if (patch.agentPersona.modes && typeof patch.agentPersona.modes === "object") {
      const prevModes =
        prev.modes && typeof prev.modes === "object" && !Array.isArray(prev.modes)
          ? { ...prev.modes }
          : {};
      const nextModes = { ...prevModes };
      for (const [mode, persona] of Object.entries(patch.agentPersona.modes)) {
        if (persona === null) {
          delete nextModes[mode];
        } else {
          nextModes[mode] = persona;
        }
      }
      next.modes = nextModes;
    }
    base.agentPersona = next;
  }
  if (patch.updateCheck && typeof patch.updateCheck === "object") {
    const prev =
      base.updateCheck && typeof base.updateCheck === "object" ? { ...base.updateCheck } : {};
    base.updateCheck = { ...prev, ...patch.updateCheck };
  }
  if (patch.roles && typeof patch.roles === "object") {
    const roles = mergeRoles(base.roles, patch.roles);
    if (Object.keys(roles).length > 0) base.roles = roles;
    else delete base.roles;
  }
  return base;
}

/** Export only safe, UI-relevant config fields (no full nested onboarding checks). */
export function allowlistConfig(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "invalid" };
  }
  const summary = {};
  if (typeof raw.onboarded === "boolean") summary.onboarded = raw.onboarded;
  if (typeof raw.autoHandoff === "boolean") summary.autoHandoff = raw.autoHandoff;
  if (typeof raw.interTickCooldownMs === "number") {
    summary.interTickCooldownMs = raw.interTickCooldownMs;
  }
  if (raw.fieldReportReviewCadence && typeof raw.fieldReportReviewCadence === "object") {
    const frc = {};
    if (typeof raw.fieldReportReviewCadence.enabled === "boolean") {
      frc.enabled = raw.fieldReportReviewCadence.enabled;
    }
    if (typeof raw.fieldReportReviewCadence.tickThreshold === "number") {
      frc.tickThreshold = raw.fieldReportReviewCadence.tickThreshold;
    }
    if (Object.keys(frc).length > 0) summary.fieldReportReviewCadence = frc;
  }
  if (raw.updateCheck && typeof raw.updateCheck === "object") {
    const uc = {};
    if (typeof raw.updateCheck.enabled === "boolean") uc.enabled = raw.updateCheck.enabled;
    if (typeof raw.updateCheck.intervalDays === "number") {
      uc.intervalDays = raw.updateCheck.intervalDays;
    }
    if (Object.keys(uc).length > 0) summary.updateCheck = uc;
  }
  if (raw.onboarding && typeof raw.onboarding === "object") {
    summary.onboarding = {
      status: typeof raw.onboarding.status === "string" ? raw.onboarding.status : "unknown",
      contractVersion: raw.onboarding.contractVersion,
    };
  }
  if (raw.externalPlanReview && typeof raw.externalPlanReview === "object") {
    const epr = { enabled: !!raw.externalPlanReview.enabled };
    if (typeof raw.externalPlanReview.backend === "string") {
      epr.backend = truncateStr(raw.externalPlanReview.backend, 64);
    }
    if (typeof raw.externalPlanReview.autoRemediate === "boolean") {
      epr.autoRemediate = raw.externalPlanReview.autoRemediate;
    }
    if (typeof raw.externalPlanReview.offerOnExhausted === "boolean") {
      epr.offerOnExhausted = raw.externalPlanReview.offerOnExhausted;
    }
    if (typeof raw.externalPlanReview.mode === "string") {
      epr.mode = truncateStr(raw.externalPlanReview.mode, 32);
    }
    if (typeof raw.externalPlanReview.midBatchAudits === "boolean") {
      epr.midBatchAudits = raw.externalPlanReview.midBatchAudits;
    }
    if (typeof raw.externalPlanReview.preflight === "string") {
      epr.preflight = truncateStr(raw.externalPlanReview.preflight, 16);
    }
    if (typeof raw.externalPlanReview.reviewerModel === "string") {
      epr.reviewerModel = truncateStr(raw.externalPlanReview.reviewerModel, 64);
    }
    if (typeof raw.externalPlanReview.advisorModel === "string") {
      epr.advisorModel = truncateStr(raw.externalPlanReview.advisorModel, 64);
    }
    if (typeof raw.externalPlanReview.waitSliceSeconds === "number") {
      epr.waitSliceSeconds = raw.externalPlanReview.waitSliceSeconds;
    }
    if (typeof raw.externalPlanReview.waitTimeoutSeconds === "number") {
      epr.waitTimeoutSeconds = raw.externalPlanReview.waitTimeoutSeconds;
    }
    summary.externalPlanReview = epr;
  }
  const roles = allowlistRoles(raw.roles);
  if (roles) summary.roles = roles;
  if (raw.agentPersona && typeof raw.agentPersona === "object") {
    const modes = {};
    if (raw.agentPersona.modes && typeof raw.agentPersona.modes === "object") {
      for (const [mode, persona] of Object.entries(raw.agentPersona.modes)) {
        modes[mode] = truncateStr(persona, 64);
      }
    }
    summary.agentPersona = {
      default: truncateStr(raw.agentPersona.default, 64),
      modes,
    };
  } else if (raw.workspaceSkin && typeof raw.workspaceSkin === "object") {
    // Legacy key: surface as agentPersona for Mission Control consumers.
    const modes = {};
    if (raw.workspaceSkin.modes && typeof raw.workspaceSkin.modes === "object") {
      for (const [mode, persona] of Object.entries(raw.workspaceSkin.modes)) {
        modes[mode] = truncateStr(persona, 64);
      }
    }
    summary.agentPersona = {
      default: truncateStr(raw.workspaceSkin.default, 64),
      modes,
    };
  }
  return summary;
}

export function isAllowedOrigin(origin, port) {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    const resolvedPort = url.port || (url.protocol === "https:" ? "443" : "80");
    return (
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      resolvedPort === String(port)
    );
  } catch {
    return false;
  }
}

/**
 * DNS-rebinding guard: accept only a Host header naming this server by a
 * loopback literal (`localhost`, `127.0.0.1`, `[::1]`) on `port`. In broadcast
 * mode a LAN IPv4 literal of this machine (or the IPv4 bind host) on `port` is
 * accepted too. A hostname that merely resolves here (rebinding) never is.
 * In editor-forward mode (ADR 2026-11-20 point 4, accepted 2026-11-29) the
 * loopback literals are accepted on any port, because the editor's
 * asExternalUri forward may land on a different local port; a hostname that is
 * not a loopback literal still answers 421, so the DNS-rebinding defence
 * (which rests on the name) holds. The token gate (tokenRequired on loopback
 * in that mode) covers the rest.
 * @param {unknown} hostHeader
 * @param {unknown} port
 * @param {{ broadcast?: boolean, editorForward?: boolean, lanAddresses?: string[], bindHost?: string }} [opts]
 */
export function isAllowedHostHeader(hostHeader, port, opts = {}) {
  if (!hostHeader || typeof hostHeader !== "string") return false;
  let url;
  try {
    url = new URL(`http://${hostHeader.trim()}`);
  } catch {
    return false;
  }
  if (url.username || url.password || url.pathname !== "/") return false;
  const name = url.hostname.toLowerCase();
  const loopbackLiteral = name === "localhost" || name === "127.0.0.1" || name === "[::1]";
  const resolvedPort = url.port || "80";
  if (resolvedPort !== String(port)) {
    // Editor-forward mode: the editor's forward may land on a different
    // local port, but only a loopback literal is ever relaxed.
    return opts.editorForward === true && loopbackLiteral;
  }
  if (loopbackLiteral) return true;
  if (!opts.broadcast) return false;
  // The operator-chosen bind host (not a wildcard) names this server by definition.
  const bind = typeof opts.bindHost === "string" ? opts.bindHost.trim().toLowerCase() : "";
  if (bind && bind !== "0.0.0.0" && bind !== "::" && bind === name) return true;
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(name)) return false;
  const lan = opts.lanAddresses ?? listLanIPv4Addresses();
  return lan.includes(name);
}

export function applyCorsHeaders(req, res, port) {
  const origin = req.headers?.origin;
  if (isAllowedOrigin(origin, port)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    return true;
  }
  return false;
}

export function isUnderDashboard(resolvedPath, dashboardReal) {
  return resolvedPath === dashboardReal || resolvedPath.startsWith(`${dashboardReal}/`);
}

/**
 * Resolve a static pathname to an absolute file under dashboardReal, or null if blocked.
 * fs hooks default to node:fs for production; tests may inject mocks.
 */
export function resolveDashboardStatic(
  pathname,
  { dashboardDir, dashboardReal, existsSync, realpathSync },
) {
  let rel = pathname;
  if (rel === "/" || rel === "") {
    rel = "/dashboard.html";
  }

  if (!rel.startsWith("/") || rel.includes("..") || rel.includes("\\")) {
    return null;
  }

  for (const segment of rel.split("/").filter(Boolean)) {
    if (segment.startsWith(".")) {
      return null;
    }
  }

  const candidate = resolve(dashboardDir, `.${rel}`);
  if (!isUnderDashboard(candidate, dashboardReal)) {
    return null;
  }

  if (!existsSync(candidate)) {
    return null;
  }

  try {
    const fileReal = realpathSync(candidate);
    if (!isUnderDashboard(fileReal, dashboardReal)) {
      return null;
    }
    return fileReal;
  } catch {
    return null;
  }
}
