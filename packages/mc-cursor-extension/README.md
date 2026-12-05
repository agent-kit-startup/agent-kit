# mc-cursor-extension (spike)

Mission Control inside Cursor as a read-only side panel. Spike of
`mc-in-cursor-2026-11-18` p3 — **not published**; local VSIX install by the
operator only (p4 owns the Open VSX channel).

Host model: ADR `2026-11-20_mission-control-cursor-extension-host` (Accepted
2026-11-29). The webview frames the workspace's own loopback panel served by
`agent-kit dashboard` (unforked, own origin, live SSE). It registers no panel
actions and never offers `/git-prod` (copy-only host, actions allowlist ADR
point 1). Remote workspaces (Remote-SSH / Dev Containers / WSL) start the
panel on the remote host with a generated session token and
`MISSION_CONTROL_EDITOR_FORWARD=1`, and frame the `vscode.env.asExternalUri`
result only when it is a loopback literal.

## Files

- `src/logic.mjs` — pure decisions (loopback literal, framed source pick,
  starter URL extraction, token format). Unit tested from
  `packages/cli/src/dashboard/mc-cursor-extension.test.ts`.
- `src/extension.js` — the vscode host (webview view, starter, addPlugin
  developer evidence command).

## Package the VSIX (spike)

```
cd packages/mc-cursor-extension
pnpm exec vsce package --no-dependencies   # -> mc-cursor-extension-<version>.vsix
```

The operator installs the `.vsix` locally in Cursor 3.30 and reports: the
view shows live MC, config writes from the framed origin stay refused, and
whether `Mission Control (dev): try cursor.plugins.addPlugin` keeps the
plugin across restarts.
