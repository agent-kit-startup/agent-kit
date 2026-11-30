# pi kit surface

How a [pi](https://pi.dev) (`pi-coding-agent`) session gets Agent Kit: what pi reads on its own, what the opt-in extension adds, and how approvals work without a question tool.

**Decision:** ADR `.cursor/memory/decisions/2026-11-28_pi-harness-interactive-surface-extension.md`. Verified on pi 1.6.1.

## What pi reads without the extension

pi loads `AGENTS.md` and `CLAUDE.md` from the working folder and its parents in every session, trusted or not. The kit contract therefore already reaches pi. Without the extension a pi session has no kit slash commands, no kit skills and no session-start context (hard rules, HANDOFF excerpt, pending plans).

## What the extension adds

The CLI npm package is also a pi package. It ships one extension, `pi/agent-kit.ts`, listed under the `pi` key of `packages/cli/package.json`. In any folder that belongs to a kit project the extension:

| Surface | Source | Notes |
|---------|--------|-------|
| Slash commands | the kit command directory, as pi prompt templates | Read in place. Nothing is generated or copied into the repository. |
| Skills | the kit skill directories (core, domain, community) | Read in place. Core skills set `disable-model-invocation: true`, so they appear as `/skill:<name>` and not in the model's skill list. |
| Session context | `agent-kit hook session-start --format pi` | Added to the system prompt as a named `agent-kit` section. |
| Command arguments | the text after a kit slash command | pi drops arguments a template does not reference. The extension passes them to the model as an `ARGUMENTS: ...` message right after the command. |
| `/agent-kit [path]` | the given folder (default: pi's working folder) | Re-points the bridge. pi has no `/cd`, and a `cd` in its bash tool does not change pi's folder. Run `/reload` afterwards to load that folder's commands. |

Where the kit lives comes from `agent-kit paths --json`, so the extension does not name the kit's folders. The extension runs only the `agent-kit` binary on PATH, never code from the repository.

The extension is fail-open. If `agent-kit` is missing, too old to have `paths`, exits with an error or times out, pi keeps working without kit context and shows one warning. In `pi --print` there is no UI, so that warning is not shown.

Removing the extension leaves the repository unchanged.

## Install

```bash
agent-kit pi install            # user level: pi install npm:@dadado/agent-kit-cli@<this CLI's version>
agent-kit pi install --dry-run  # print the pi command without running it
agent-kit pi remove             # pi remove npm:@dadado/agent-kit-cli
```

- The install is opt-in. `agent-kit install`, `update`, `doctor` and headless ticks never run it.
- It is idempotent. When `pi list` already shows the same version it does nothing, and another configured version is replaced.
- pi installs npm packages in its own folder, outside the Node version manager's prefix, so a Node upgrade does not remove it. `pi update` follows later releases.
- `--local` writes the project's `.pi/settings.json` instead of the user settings. pi loads project packages only after you trust the project. Once that file exists, pi refuses to change it in an untrusted project. Pass `--approve` to let pi make that one change. pi's saved trust is not modified.
- If a standalone `~/.pi/agent/extensions/agent-kit.ts` exists (an older hand-made bridge), the install warns, because both would load.

The extension needs an `agent-kit` CLI that has the `paths` command.

## Approvals (HITL) in pi

pi has no structured question tool. With `--format pi` the session context carries a `Host: pi` section. Wherever a rule, command, skill, `AGENTS.md` or `CLAUDE.md` says to ask through a question tool, the agent prints one line `HITL_GATE: <ask-id> | <label 1> | <label 2> | ...` followed by the same labels as one numbered list, then waits for your answer. Skip or cancel means stop. `/git-prod` never runs without your explicit yes.

## Trust

pi loads a user-level extension in every folder, including folders you have not trusted. The bridge works in any folder that has a kit root. That folder supplies markdown (commands and skills), the same kind of input as the `AGENTS.md` and `CLAUDE.md` that pi already loads there. The bridge never executes code from the folder.

## Harness detection

A process runs inside pi when `PI_CODING_AGENT=true` (or `AI_AGENT=pi`) is in its environment. The kit never infers the harness from the model name: a local Qwen model running in pi is a pi session, not Qwen Code.

## Not in scope

- pi as a headless tick backend (`agent-kit run-plan`) belongs to plan `colony-local-models-omarchy-panel-2026-11-27` (backend `local`).
- No `.pi/` mirror, no `PI.md` and no generator in consumers.

## Related

- [Claude CLI kit-load](claude-cli-kit-load.md): the Claude Code equivalent (CLAUDE.md, adapters, SessionStart hook)
- [Marketplace](marketplace.md): store and host listings
