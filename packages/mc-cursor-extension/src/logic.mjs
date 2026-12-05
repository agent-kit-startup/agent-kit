/**
 * Pure logic for the Mission Kit Mission Control Cursor extension
 * (packages/mc-cursor-extension). No `vscode` import: this file is unit
 * tested from packages/cli (src/dashboard/mc-cursor-extension.test.ts) and
 * reused unchanged by the extension host.
 *
 * Host model: ADR 2026-11-20_mission-control-cursor-extension-host,
 * accepted 2026-11-29. The view frames the workspace's own loopback panel;
 * in a remote workspace it frames the `asExternalUri` result, and only when
 * that result is a loopback literal.
 */

/** True for the three loopback literals the Host guard relaxes in editor-forward mode. */
export function isLoopbackLiteralHost(hostname) {
  if (typeof hostname !== "string") return false;
  const h = hostname.trim().toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
}

/**
 * Pick what the webview shows.
 * @param {{ url?: string | null, token?: string | null, resolvedUriString?: string | null }} input
 *   - url: the URL `agent-kit dashboard` printed for this workspace (loopback).
 *   - token: the session token the extension generated (remote workspaces only).
 *   - resolvedUriString: the `vscode.env.asExternalUri` result string (remote workspaces).
 * @returns
 *   | { kind: "frame", href: string }
 *   | { kind: "copy", text: string, reason: string }
 */
export function pickFramedSource({ url, token = null, resolvedUriString = null } = {}) {
  if (!url || typeof url !== "string" || !/^https?:\/\//.test(url)) {
    return {
      kind: "copy",
      text: "",
      reason: "The panel did not start yet (no URL from `agent-kit dashboard`).",
    };
  }
  if (resolvedUriString) {
    let uri;
    try {
      uri = new URL(resolvedUriString);
    } catch {
      return {
        kind: "copy",
        text: resolvedUriString,
        reason: "The editor returned an unparseable forward URI; nothing is framed.",
      };
    }
    if (!isLoopbackLiteralHost(uri.hostname)) {
      return {
        kind: "copy",
        text: `${url}${tokenQuery(token)}`,
        reason: `The editor's forward resolved to ${uri.hostname}, which is not a loopback literal; nothing is framed. Copy the URL and open it in a browser.`,
      };
    }
    return { kind: "frame", href: withToken(resolvedUriString, token) };
  }
  return { kind: "frame", href: withToken(url, token) };
}

/** Append ?token= only when the URI carries no token parameter yet. */
export function withToken(uriString, token) {
  if (!token || typeof uriString !== "string") return uriString;
  try {
    const u = new URL(uriString);
    if (u.searchParams.has("token")) return uriString;
    u.searchParams.set("token", token);
    return u.toString();
  } catch {
    return uriString;
  }
}

function tokenQuery(token) {
  return token ? `?token=${encodeURIComponent(token)}` : "";
}

/** 24-byte random session token, same format as the broadcast token. */
export function generateSessionToken(randomBytes) {
  return randomBytes(24).toString("base64url");
}

/**
 * Extract the printed panel URL from `agent-kit dashboard` stdout.
 * The starter prints the bare URL on its own line before anything else.
 * @param {string} stdout
 * @returns {string | null}
 */
export function extractStartUrl(stdout) {
  if (typeof stdout !== "string") return null;
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^https?:\/\/[0-9A-Za-z.:/?=&%-]+$/.exec(line.trim());
    if (m) return m[0];
  }
  return null;
}
