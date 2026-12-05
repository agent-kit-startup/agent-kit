/**
 * Mission Kit Mission Control — Cursor extension (spike, p3 of
 * mc-in-cursor-2026-11-18). Read-only host: frames the workspace's own
 * loopback panel; never registers panel actions, never offers /git-prod
 * (ADR 2026-11-20_mission-control-cursor-extension-host, accepted 2026-11-29;
 * actions allowlist ADR point 1: copy-only host).
 *
 * Local workspace: frames the verified `agent-kit dashboard` URL.
 * Remote workspace (Remote-SSH / Dev Containers / WSL): starts the panel on
 * the remote host with a generated session token and
 * MISSION_CONTROL_EDITOR_FORWARD=1, frames the `vscode.env.asExternalUri`
 * result, and only when that result is a loopback literal.
 *
 * Pure decisions (loopback literal, framed source, URL extraction, token
 * format) live in ./logic.mjs and are unit tested from packages/cli.
 */
import { randomBytes } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { spawn } from "node:child_process";
import * as vscode from "vscode";
import {
  extractStartUrl,
  generateSessionToken,
  isLoopbackLiteralHost,
  pickFramedSource,
} from "./logic.mjs";

const VIEW_ID = "missionKit.missionControl";
const START_TIMEOUT_MS = 20_000;
const DATA_TIMEOUT_MS = 10_000;

/** @type {vscode.OutputChannel | null} */
let output = null;

export function activate(context) {
  output = vscode.window.createOutputChannel("Mission Kit MC");
  context.subscriptions.push(
    output,
    vscode.window.registerWebviewViewProvider(VIEW_ID, new MissionControlViewProvider(), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("missionKit.missionControl.reveal", async () => {
      await vscode.commands.executeCommand("missionKit.missionControl.focus");
    }),
    vscode.commands.registerCommand("missionKit.missionControl.testAddPlugin", async () =>
      runAddPluginEvidence(),
    ),
  );
}

export function deactivate() {}

function log(line) {
  output?.appendLine(line);
}

/**
 * Developer command (evidence only, ADR point 7): try the unofficial
 * `vscode.cursor.plugins.addPlugin` once against the workspace's
 * .cursor-plugin so the operator can record whether Cursor keeps the plugin
 * across restarts. Shipping it needs a new decision; this command never
 * auto-registers anything.
 */
async function runAddPluginEvidence() {
  const plugins = /** @type {any} */ (vscode.cursor ?? {})?.plugins;
  if (typeof plugins?.addPlugin !== "function") {
    vscode.window.showInformationMessage(
      "vscode.cursor.plugins.addPlugin is not available in this build; nothing registered.",
    );
    log("addPlugin: API not available in this build.");
    return;
  }
  const ws = vscode.workspace.workspaceFolders?.[0];
  const target = ws ? `${ws.uri.fsPath}/.cursor-plugin` : undefined;
  if (!target || !existsSync(target)) {
    vscode.window.showInformationMessage(
      "No workspace .cursor-plugin to register; addPlugin needs a plugin path (spike evidence only).",
    );
    return;
  }
  try {
    const result = await plugins.addPlugin({ path: target });
    log(`addPlugin result: ${JSON.stringify(result ?? null)}`);
    vscode.window.showInformationMessage(
      `addPlugin returned ${JSON.stringify(result ?? null)} (Mission Kit MC output; verify it survives a restart).`,
    );
  } catch (err) {
    log(`addPlugin threw: ${String(err)}`);
    vscode.window.showInformationMessage(
      `addPlugin threw ${String(err?.message ?? err)} (Mission Kit MC output).`,
    );
  }
}

class MissionControlViewProvider {
  async resolveWebviewView(view) {
    view.webview.options = { enableScripts: true };
    view.webview.html = renderPending("Starting Mission Control…");
    let source;
    try {
      source = await this.resolveSource();
    } catch (err) {
      source = {
        kind: "copy",
        text: "",
        reason: `Mission Control failed to start: ${String(err?.message ?? err)}`,
      };
    }
    view.webview.html =
      source.kind === "frame" ? renderFrame(source.href) : renderCopy(source.text, source.reason);
    log(`view resolved: ${source.kind}${source.reason ? ` (${source.reason})` : ""}`);
  }

  /** @returns {Promise<ReturnType<typeof pickFramedSource>>} */
  async resolveSource() {
    const ws = vscode.workspace.workspaceFolders?.[0];
    if (!ws) {
      return {
        kind: "copy",
        text: "",
        reason: "Open a workspace folder: Mission Control serves one workspace at a time.",
      };
    }
    const remote = typeof vscode.env.remoteName === "string";
    const token = remote ? generateSessionToken(randomBytes) : null;
    const { url, stderrTail } = await startPanel({ cwd: ws.uri.fsPath, remote, token });
    if (!url) {
      return {
        kind: "copy",
        text: "",
        reason: stderrTail
          ? `The starter reported: ${stderrTail}`
          : "`agent-kit dashboard` did not print a URL. Install the CLI (npm @dadado/agent-kit-cli) and reopen the view.",
      };
    }
    // system.repoRoot check, same rule as /dashboard step 3: never frame a
    // listener that serves another workspace, never kill one.
    const dataUrl = `${url.endsWith("/") ? url : `${url}/`}dashboard-data.json${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    let repoRoot = null;
    try {
      const res = await fetch(dataUrl, {
        signal: AbortSignal.timeout(DATA_TIMEOUT_MS),
        redirect: "error",
      });
      if (res.ok) repoRoot = /** @type {any} */ (await res.json())?.system?.repoRoot ?? null;
    } catch {
      const host = safeHost(url);
      if (!isLoopbackLiteralHost(host)) {
        return {
          kind: "copy",
          text: url,
          reason: "The printed URL is not loopback; nothing is framed.",
        };
      }
      // Unreachable data endpoint on a loopback URL: frame it and let the
      // panel show its own error (the starter waited for a 200).
    }
    try {
      const realRoot = realpathSync(ws.uri.fsPath);
      if (repoRoot && String(repoRoot) !== String(realRoot)) {
        return {
          kind: "copy",
          text: url,
          reason: `The running listener serves another workspace (${String(repoRoot).split("/").pop()}); it was left untouched. Copy the URL if you still want it.`,
        };
      }
    } catch {
      // workspace path unreadable: fall through to the framed source pick.
    }
    if (remote) {
      const external = await vscode.env.asExternalUri(vscode.Uri.parse(url));
      return pickFramedSource({ url, token, resolvedUriString: external.toString(true) });
    }
    return pickFramedSource({ url, token });
  }
}

/**
 * Start (or reuse) the workspace's Mission Control and wait for the printed URL.
 * @param {{ cwd: string, remote: boolean, token: string | null }} opts
 * @returns {Promise<{ url: string | null, stderrTail: string | null }>}
 */
async function startPanel({ cwd, remote, token }) {
  const env = {
    ...process.env,
    MISSION_CONTROL_NO_OPEN: "1",
  };
  if (remote) {
    if (token) env.MISSION_CONTROL_TOKEN = token;
    env.MISSION_CONTROL_EDITOR_FORWARD = "1";
  }
  return new Promise((resolvePromise) => {
    let child;
    try {
      child = spawn("agent-kit", ["dashboard"], {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      resolvePromise({ url: null, stderrTail: String(err?.message ?? err) });
      return;
    }
    let out = "";
    let err = "";
    let settled = false;
    const finish = (url, stderrTail) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // already gone (it may detach-start the server and exit)
      }
      resolvePromise({ url, stderrTail });
    };
    const timer = setTimeout(
      () => finish(extractStartUrl(out), err.slice(-300) || null),
      START_TIMEOUT_MS,
    );
    child.stdout?.on("data", (chunk) => {
      out += String(chunk);
      const url = extractStartUrl(out);
      if (url) finish(url, null);
    });
    child.stderr?.on("data", (chunk) => {
      err = `${err}${String(chunk)}`.slice(-1000);
    });
    child.on("error", (e) => finish(null, String(e?.message ?? e)));
    child.on("close", (code) => {
      const url = extractStartUrl(out);
      if (url) finish(url, null);
      else if (code === 0) finish(null, null);
      else finish(null, err.slice(-300) || `starter exited ${code}`);
    });
  });
}

function renderPending(message) {
  return page(
    `<div style="padding:16px;font-family:var(--vscode-font-family)">${escapeHtml(message)}</div>`,
  );
}

function renderFrame(href) {
  let origin;
  try {
    origin = new URL(href).origin;
  } catch {
    origin = "none";
  }
  return page(
    `<iframe src="${escapeHtml(href)}" allow="clipboard-write" style="width:100%;height:100vh;border:0;display:block"></iframe>`,
    origin,
  );
}

function renderCopy(text, reason) {
  const copyButton = text ? `<button id="mc-copy">Copy URL</button>` : "";
  const script = text
    ? `<script>document.getElementById("mc-copy").addEventListener("click", () => { navigator.clipboard.writeText(document.getElementById("mc-url").textContent).then(() => { document.getElementById("mc-copy").textContent = "Copied"; }); });</script>`
    : "";
  return page(
    [
      `<div style="padding:16px;font-family:var(--vscode-font-family);white-space:pre-wrap">`,
      `<p>${escapeHtml(reason)}</p>`,
      text ? `<code id="mc-url">${escapeHtml(text)}</code> ` : "",
      copyButton,
      `</div>${script}`,
    ].join(""),
  );
}

function page(body, frameOrigin = "none") {
  const nonce = randomBytes(16).toString("base64");
  return [
    "<!DOCTYPE html>",
    '<html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${frameOrigin}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">`,
    `</head><body style="margin:0;background:var(--vscode-editor-background,color:#1e1e1e)">${body.replace(/<script>/g, `<script nonce="${nonce}">`)}</body></html>`,
  ].join("\n");
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
