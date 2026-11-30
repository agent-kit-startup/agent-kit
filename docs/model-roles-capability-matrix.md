# Model roles: per-backend capability matrix

What each agent backend lets the kit control for the three model roles (worker, subworker, reviewer). The `roles` config key (ADR `2026-11-16_model-roles-config-contract.md`) and the Mission Control Config tab read this table: a value the matrix marks **unsupported** is rejected or ignored with a warning, never guessed.

Verified 2026-11-16 against the installed CLIs (`claude` 2.1.325, `cursor-agent` 2026.11.13-eacade1, `codex` 0.169.0, `ori` 0.17.0) and the vendor docs linked below. Rows marked *unverified* came from a vendor doc summary that could not be checked against a local binary or verbatim text; the kit does not wire them.

## Summary

| Backend (`--backend`) | Worker model (`roles.worker.model`) | Subworker model (`roles.subworker`) | Model list for a picker | Reviewer on the same subscription |
|---|---|---|---|---|
| `claude` | Supported: `claude -p --model <alias or full id>` | Supported: `CLAUDE_CODE_SUBAGENT_MODEL` in the tick env | No listing command; static aliases plus free text | Supported (review job and audits launcher) |
| `cursor-agent` | Supported: `cursor-agent -p --model <id>` | Unsupported as a separate role: subagents use `model: inherit` (the worker model) | `cursor-agent models` / `--list-models` | Supported (review job and audits launcher; Claude-family names collapse to `auto` on the launcher) |
| `codex` (explicit-only) | Supported: `codex exec --model <id>` | Unsupported in the kit (vendor key documented, not wired; warns) | `codex debug models` (JSON catalog) | Unsupported (no review path on codex) |
| `openrouter` (explicit-only, `ori claude`) | Supported: Ori `--model <openrouter id>` before `--` | Unsupported (warns): Claude Code's variable would need an OpenRouter-mapped id | No listing command in `ori --help`; free text | Unsupported (no review path on Ori) |
| `cursor-acp` (explicit-only) | Unsupported: the model is not sent over ACP (warns) | Unsupported (warns) | Not applicable | Unsupported (no review path on ACP) |
| `local` (explicit-only, pi) | Supported and required: `--model <source>:<id>` from `agent-kit models`, mapped to pi's `--provider` / `--model` | Unsupported (warns): pi has no subagents in the tick | `agent-kit models --json` | Unsupported (no review path on pi; a `tick` reviewer runs only on a backend you name) |

Paid backends (`codex`, `cursor-acp`, `openrouter`) stay explicit-only: naming one in `roles.worker.backend` is an explicit choice, and a missing binary fails the run instead of falling back to another billed backend (`EXPLICIT_ONLY_BACKENDS` in `packages/cli/src/plan-loop/detect.ts`). `local` is explicit-only in the other direction: a model on this machine may not finish a tick, so `auto` never picks it, and a missing pi or model stops the run instead of moving it to a paid engine.

> **Small models may not finish a tick.** A `local` tick is the same one-tick contract as every backend, and a model on this machine can miss it: no `LOOP_TICK_RESULT` line, no HANDOFF write, a loop of tool calls, or a provider error. What the loop catches stops the run as a failed tick, never a success: a provider error, an aborted run or a prompt pi refuses (`tick failed`), a non-zero pi exit (`local exited with code N`), no sentinel with no to-do completed (`tick without sentinel and no progress`), and a `LOOP_TICK_RESULT: continue` that lowered no pending count and left the plan and HANDOFF byte-identical (`tick reported continue without progress`, exit 1; under Countdown, Circuit's Dead). What it does not catch: a tick with no sentinel that did complete a to-do continues with a warning, as on every backend; a `continue` tick that touched HANDOFF counts as progress whatever it wrote there; and there is no turn or time cap, so a model that loops runs until you stop it. Check the tick log before trusting a local run with real work.

## Evidence per backend

### claude

- **Worker model.** `claudeHeadlessArgs` appends `--model` (`packages/cli/src/plan-loop/backends.ts:1050-1052`). `claude --help` (2.1.325): "`--model <model>` Model for the current session. Provide an alias for the latest model (e.g. 'fable', 'opus', or 'sonnet') or a model's full name." Current full ids: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`.
- **Subworker model.** `CLAUDE_CODE_SUBAGENT_MODEL` sets "the default model for subagents ... that aren't assigned a model another way" (https://code.claude.com/docs/en/model-config). Precedence (https://code.claude.com/docs/en/sub-agents, "Choose a model"): per-invocation `model` parameter, then the subagent definition's `model` field (including `inherit`), then `CLAUDE_CODE_SUBAGENT_MODEL`, then the main conversation's model. The variable string is present in the 2.1.325 binary. Limits the kit records and does not work around:
  - a subagent definition with its own `model:` wins over the variable (the kit generates no `.claude/agents/`, so kit subagents have none);
  - the built-in Explore and Plan agents do not change model on the variable alone;
  - `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` would override definitions too; the kit never sets it.
  Frontmatter `model:` accepts `sonnet`, `opus`, `haiku`, `fable`, a full id such as `claude-opus-5-5`, or `inherit` (same page, frontmatter reference).
- **Model list.** No listing command in `claude --help` or the model-config page; the only listing path documented is gateway discovery (`CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`), which the kit does not use. Picker source: the aliases `opus`, `sonnet`, `haiku`, `fable` plus free text.
- **Reviewer.** Review job: `claudeReviewArgs` passes `--model` (`backends.ts:1087`), `REVIEW_BACKENDS` = claude, cursor-agent (`packages/cli/src/plan-loop/review-job.ts:64`). Audits launcher: `claude --model "${WAIT_REVIEWER_MODEL:-sonnet}"` (`.cursor/scripts/plan-external-review.sh:1739-1741`), advisor `--model "${ADVISOR_MODEL:-opus}"` (`:1806`). One subscription can run both worker and reviewer: the launcher and the review job refuse only the identical model and warn on a same-family pair (`review_model_relation` in `plan-external-review.sh`, `reviewModelRelation` in `packages/cli/src/plan-loop/model-roles.ts`; ADR `2026-11-16_reviewer-same-family-rule.md`).

### cursor-agent

- **Worker model.** `cursorAgentHeadlessArgs` appends `--model` (`backends.ts:861`). `cursor-agent --help` (2026.11.13-eacade1): "`--model <model>` Model to use (e.g., gpt-5, sonnet-4-thinking). Parameterized models accept quoted bracket overrides". Docs: https://cursor.com/docs/cli/reference/parameters.
- **Subworker model.** Cursor subagents read the `model` frontmatter of `.cursor/agents/*.md`: "`inherit` or a specific model ID", default `inherit` = "Uses the same model as the parent agent" (https://cursor.com/docs/agent/subagents). The kit ships `model: inherit`, so Cursor subagents follow the worker model. A separate subworker model would mean rewriting managed L0 files per workspace, so the role is unsupported on this backend and warns once.
- **Model list.** `cursor-agent --list-models` and `cursor-agent models` ("List available models for this account"), in local help and the parameters page.
- **Reviewer.** `cursorAgentReviewArgs` passes `--model` (`backends.ts:890`); the launcher runs `cursor-agent -p ... --model "$WAIT_REVIEWER_MODEL"` (`plan-external-review.sh:1734`) and collapses a Claude-family reviewer name to `auto` (`effective_reviewer_model`, `:1552-1586`).

### codex (explicit-only)

- **Worker model.** `codexExecArgs` / `codexResumeArgs` append `--model` (`packages/cli/src/plan-loop/codex.ts:66,74`). `codex exec --help` (0.169.0): "`-m, --model <MODEL>` Model the agent should use".
- **Subworker model.** *Unverified for wiring:* the Codex config reference documents `agents.default_subagent_model` ("Default model for spawned agents. An explicit spawn model takes precedence"), and the key string is present in the 0.169.0 binary, but the source page was only available as a summary (https://learn.chatgpt.com/docs/config-file/config-reference, moved from developers.openai.com). The kit does not pass it; `roles.subworker` on codex warns once.
- **Model list.** `codex debug models` ("Render the raw model catalog as JSON", local `codex debug --help`).
- **Reviewer.** No review path: the review job accepts claude or cursor-agent only (`review-job.ts:64`), the launcher accepts `auto|claude|cursor`.

### openrouter (explicit-only, `ori claude`)

- **Worker model.** `openrouterArgs` puts Ori's `--model` before `--` (`backends.ts:1275-1278`). `ori claude --help` (0.17.0): "`--model <string>` OpenRouter model ID, such as `anthropic/claude-sonnet-4.6`; the launcher translates it to the upstream model setting". No fallback to plain `claude` (`detect.ts` install hint, ADR 2026-09-19 Amend 2026-10-21).
- **Subworker model.** Unsupported: Ori seeds Claude Code's model catalog and translates only its own `--model`; whether `CLAUDE_CODE_SUBAGENT_MODEL` with an OpenRouter id is honored is not documented. The kit does not set it on this backend and warns once.
- **Model list.** No models command in `ori --help`; free text.
- **Reviewer.** No review path.

### local (explicit-only, pi)

- **Worker model.** Required: `--backend local` without `--model` stops before the loop starts. The id is `<source>:<id>` from `agent-kit models` (ADR `2026-11-28_local-model-backend-pi.md` point 4) and must match the role model pattern; an id outside it (a space, `@`, over 128 characters) is refused with a message, never passed on. The backend resolves it through the same discovery at tick start: an unknown id or a model that is not runnable stops the tick naming `agent-kit models`. Omarchy models reach pi through `omarchy-models overlay pi <recipe>` (`--extension <printed path> --provider <printed provider> --model <printed model>`); Ollama, LM Studio and llama.cpp models through a temporary provider extension (`agent-kit-local`, OpenAI-compatible, placeholder key) in a kit-owned temp directory removed after the tick (`packages/cli/src/plan-loop/local.ts`).
- **Subworker model.** Unsupported: the tick runs one pi session and no subagents; `roles.subworker` warns once.
- **Model list.** `agent-kit models --json` (section below).
- **Reviewer.** No review path on pi. With `roles.reviewer.scope: tick`, a local tick is reviewed only when `roles.reviewer.backend` names `claude` or `cursor-agent`; left at `auto` the review is skipped with one warning, so a local run never reaches a paid engine on its own.
- **Isolation.** pi runs with `--mode rpc --no-session --offline --no-extensions --extension <kit provider> --no-skills --no-prompt-templates --no-approve` and `PI_OFFLINE=1`, `PI_SKIP_VERSION_CHECK=1`, `PI_TELEMETRY=0`: no user extension, skill or prompt template adds context, project-local pi files are ignored, no session file is written and nothing starts a network call at startup. `AGENTS.md` / `CLAUDE.md` still load (pi reads them regardless of trust).
- **No limit escape.** `--on-limit` is refused with `--backend local`, and the loop runs no usage-limit detection on a local tick, so nothing can move it to another engine.

### cursor-acp (explicit-only)

- **Worker model.** Unsupported: `runCursorAcp` prints "--model is not sent over ACP; the agent's default model runs." (`packages/cli/src/plan-loop/cursor-acp.ts:147`). The ACP page documents no model selection over ACP (https://cursor.com/docs/cli/acp).
- **Subworker model.** Unsupported.
- **Model list.** Not applicable.
- **Reviewer.** No review path.

## How the kit uses this table

- `packages/cli/src/plan-loop/model-roles.ts` holds the same table as data (`ROLE_CAPABILITIES`), and `dashboard/lib/guards.mjs` mirrors it for the Config tab; a parity test keeps them equal.
- Unsupported worker model: rejected by the Config tab, warned and dropped by the CLI.
- Unsupported subworker model: rejected by the Config tab when the worker backend is pinned, otherwise warned once per run by the CLI.
- Re-verify the table when a vendor CLI pin moves (`packages/cli/src/plan-loop/vendor-cli-pins.ts`).

## Local models: `agent-kit models`

`agent-kit models [--json]` lists the text models installed on this machine, for the `local` backend and Colony's engine picker (ADR `2026-11-28_local-model-backend-pi.md`, points 4, 5 and 11). It is read-only: it never starts, stops or calls a model, reads no credentials and sends nothing off the machine. The `local` backend (row above) resolves `--model` through the same discovery.

Sources, reported in this order (probed concurrently, 1.5 s timeout each):

| Source (`source`) | How it is read | What is listed |
|---|---|---|
| `omarchy` | `omarchy-models status --json`, only when the command is on PATH (run without a shell) | Recipes with `kind: "text"`; label, vendor, context window, endpoint and fit come from Omarchy |
| `ollama` | `GET http://127.0.0.1:11434/api/tags` | Every local tag, except cloud tags (ending `:cloud` or `-cloud`, or carrying `remote_host`: they run on Ollama's servers) and tags whose `capabilities` lack `completion` (embedding models) |
| `lmstudio` | `GET http://127.0.0.1:1234/v1/models` | Every id the server lists |
| `llamacpp` | `GET http://127.0.0.1:8080/v1/models` (llama.cpp server) | Every id the server lists |

Rules:

- **Ids are `<source>:<source id>`**, for example `omarchy:qwen3.8-27b-gufo` or `ollama:llama3.1-8b-32k:latest`. An id made of letters, digits and `._:/+=,[]-`, up to 128 characters, fits the `roles.worker.model` pattern; an id outside that set (a file path with spaces, for example) is still listed as the source reports it, but `--backend local` refuses it.
- **Loopback only.** Requests go to `127.0.0.1` only, a redirect is never followed, and an Omarchy model whose endpoint is not on loopback (a shared network model) is left out with a note.
- **Fail open per source.** A missing command, a refused port, a timeout, an HTTP error or bad JSON becomes a note on that source (`sources[].note`) and the other sources still answer. The command exits 0 even when nothing answers; it fails only on a usage error.
- **State.** `running`: the Omarchy unit is active and running, or an Ollama, LM Studio or llama.cpp server answered (they load a listed model on its first request, so the kit does not call Ollama's `/api/ps`). `stopped`: an Omarchy recipe that fits but is not running. `not-fit`: an Omarchy recipe that does not fit this machine now; `reason` carries Omarchy's `fit_reason`.
- **Runnable** means pi is on PATH and the state is not `not-fit`. A stopped Omarchy recipe counts as runnable because a run starts it. When pi is missing, every model has `runnable: false` and `reason: "pi not on PATH"` unless it already has a reason.
- **Context window** is reported only for Omarchy (its `ctx`). Ollama's `details.context_length` is the architecture maximum rather than the context Ollama serves, and the OpenAI-compatible lists carry none, so the field is left out for those sources.

JSON envelope (`schemaVersion` 1):

```json
{
  "schemaVersion": 1,
  "models": [
    {
      "id": "omarchy:qwen3.8-27b-gufo",
      "label": "Qwen3.8 27B",
      "source": "omarchy",
      "endpoint": "http://127.0.0.1:11436/v1",
      "state": "running",
      "runnable": true,
      "contextWindow": 262144,
      "vendor": "qwen"
    }
  ],
  "sources": [
    { "source": "omarchy", "ok": true },
    { "source": "ollama", "ok": true },
    { "source": "lmstudio", "ok": false, "note": "connection refused (127.0.0.1:1234)" },
    { "source": "llamacpp", "ok": false, "note": "connection refused (127.0.0.1:8080)" }
  ],
  "pi": { "found": true }
}
```

`endpoint` is always the OpenAI-compatible base ending in `/v1` (Ollama's is `http://127.0.0.1:11434/v1`). Optional fields: `contextWindow`, `vendor`, `reason`. LM Studio's `/v1/models` does not say which ids are embedding models, so one may appear in the list. Code: `packages/cli/src/plan-loop/local-models.ts`.
