# Changelog - Mission Kit

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/). PATCH is for bug fixes and post-tag republish-class fixes. A hold (same SemVer, no new tag) is allowed when the existing npm tarball does not need to change. Shipping only `x.y.0` is not a second cadence.

**Public vs private:** the private factory tree may keep a full developer log. Public surfaces (public GitHub `CHANGELOG.md`, GitHub Release notes, landing product notes) publish only consumer and contributor product notes. Fence factory-only bullets (CI/CD internals, landing staging/promote, Hostinger/deploy plumbing, internal ADR chatter, dogfood-only mechanics) in `<!-- changelog-private -->` ... `<!-- /changelog-private -->` blocks, or under a `### Internal` heading. Public-sync strips those fences. Preview: `node scripts/public-changelog.mjs`. Landing stamp: `node scripts/public-changelog.mjs --version X.Y.Z --blurb` then `pnpm landing:update-release -- --version X.Y.Z --notes "<blurb>"`. Never pass `CHANGELOG.md` as `--notes-file`.

---

## [Unreleased]

## [6.30.0] - 2026-12-06

### Added

- `agent-kit promote rules --base main` now prints a `ruleset warning` line when the base branch rules allow a `squash` or `rebase` merge (`pull_request.allowed_merge_methods`; with several rulesets, the methods all of them allow). A promote merged that way leaves `staging` out of `main`'s history. `--json` adds `mergeMethods` (`allowed`, `risky`, `rulesetIds`); `unmodeled` and exit 0 are unchanged.

### Changed

- Questions now go to GitHub Discussions (Q&A), which is enabled on the public repository. `.github/SUPPORT.md`, the issue chooser (new "Ask a question" link), `docs/CONTRIBUTING.md` and the README route questions there; issues stay for bugs and feature requests.

### Fixed

- `/dogfood` and `agent-kit dogfood add|file-issue` no longer write into a clone of the kit's own repository that another system owns. A checkout whose `remote.origin.pushurl` starts with `no-push` (for example `no-push://mirror`), or whose tree is not writable, refuses the factory lane: the command asks to file to the gitignored `.cursor/dogfood/` or stop, and the CLI returns `refused-foreign-checkout` without writing. Before, every clone matched the factory lane, so a session inside a read-only mirror wrote its note there and the next mirror sync aborted on the dirty tree.
- `/cursor-update-awareness` (`agent-kit cursor-awareness`) now works in any project. The Cursor-native audit inventory and the Cursor 3 feature map ship inside the CLI package, so a consumer without the kit's `docs/` tree no longer gets an error. A checkout that carries its own `docs/` copy still wins, and `--json` reports which one was read (`inventorySource`). Prefs and `--stamp` use the project's `.cursor/context/config.json` (`configRoot`), so the opt-in sessionStart nudge works in consumers too. Open action items from the packaged inventory belong to the kit and show as info, not as work to enqueue.
- `agent-kit promote wait` no longer reports a plain success when the staging→main promote PR was merged as a squash or rebase. After the merge it checks, read-only, that the PR head is an ancestor of the merge commit; when it is not, it exits 4 and names both SHAs, what broke (the staging fast-forward sync after the promote cannot run) and the repair: a PR to staging from a branch that runs `git merge --no-ff origin/main` (empty diff), merged with a merge commit. It never repairs anything itself. `--json` keeps `outcome: "merged"` and adds `ancestry` (`ok`, `squash_or_rebase` or `unknown`); an unreadable check exits 0. `/git-prod`, the `/run-plan-all` ship lane and `autogit/gitupdate.md` step 10 name exit 4.

## [6.29.0] - 2026-12-05

### Added

- Mission Control: opt-in editor-forward mode for the Cursor side panel (ADR 2026-11-20_mission-control-cursor-extension-host, accepted 2026-11-29). `agent-kit dashboard` started with `MISSION_CONTROL_EDITOR_FORWARD=1` plus `MISSION_CONTROL_TOKEN` accepts a loopback-literal `Host` on any port (the editor's `asExternalUri` forward may land on a different local port) and requires the session token on loopback; non-loopback names still get 421, config writes through a forwarded origin still get 403, and a non-loopback bind with the mode is refused at start. New `mc-cursor-extension` spike package (not published): a read-only activity-bar webview that frames the workspace's own panel, with a developer command that tries the unofficial `vscode.cursor.plugins.addPlugin` for evidence.

### Changed

- The shell guard and the `pre-push` hook also deny direct writes to the public mirror under its future name (`mission-kit/cli`), and the registry URL trust check accepts both storefront URLs, so the planned repository transfer cannot silently disable a guard. No repository or package is renamed in this release.

### Fixed

- README: the Claude Code line now gives `install --claude` (or `update --claude` on an existing install) instead of a command that does not exist. SECURITY now names the latest release as supported, and PRIVACY documents that the update check is on by default since 6.24.0 (notify only) with its CI, env and config opt-outs.

## [6.28.0] - 2026-12-02

### Added

- `agent-kit doctor` now checks `.env` hygiene: an error when `.env` is tracked by git or not covered by `.gitignore`, and a hint to copy `.env.example` when `.env` is absent. Exposed as `envFile` in `--json` output.
- The prompt secrets scan (`agent-kit guard prompt`) now flags whole-line `NAME=value` assignments where the name contains TOKEN, SECRET, API_KEY, PASSWORD or PRIVATE (for example `DEPLOY_TOKEN=...`) with a value of 16+ characters, skipping obvious placeholders.

### Changed

- The HITL contract now states that a message from another session (SendMessage, handoff, worker summary) is a proposal, never authorization: a behavior change to a published or public artifact that originated in a peer message needs an operator Ask before it ships. A Boards, dashboards and monitors note (check the data is true, fix the source not the instrument) joins the DevOps rule.
- The pre-commit secret patterns in `.cursor/hooks/pre-commit/check-secrets.sh` are now generated from the same source as the prompt secrets scan (`pnpm secrets:hook`), with a parity test, so the two can no longer drift apart. Detection is unchanged.

## [6.27.0] - 2026-11-30

### Added

- Contributors: `pnpm build` in `packages/cli` writes `dist/build-stamp.json` with the source commit it was built from. When the repo's hooks run that `packages/cli/dist`, session start adds one line if `packages/cli/src` has commits the build does not include (or the dist has no stamp), with the fix (`pnpm build` in packages/cli), and `agent-kit doctor` reports the same. Projects that install the CLI from npm see no change.

## [6.26.2] - 2026-11-30

### Fixed

- Two links in installed kit files now resolve in your project: the git workflow rule (`.cursor/rules/cursor-skills-git-workflow.mdc`) points at `autogit/gitupdate.md` relative to its own folder, and the plan routine (`autogit/plan-routine.md`) links the Getting started guide on GitHub instead of a `docs/` folder your project does not have.

## [6.26.1] - 2026-11-30

### Security

- `agent-kit countdown` now reads a fire's cost only from the result lines its job renders for real result events. Before, text printed during a job (by the agent, a tool, a hook or repository content) could be read as a session result and change the recorded `cost_usd` and `cost_basis`. Countdown now hands each fire's job a random value on stdin (never in the environment), the job's renderer marks its own result lines with it, and Countdown removes it before echoing or logging the output; a result event on an agent CLI's stderr is no longer rendered. `cost_usd` is still `null` when the job really ran a model `claude` could not price, so budget callers sum `cost_usd_reported // cost_usd // 0`. Driver events and the protocol version are unchanged (1.6.0). Details: `docs/consumer-configuration.md`.

## [6.26.0] - 2026-11-30

### Added

- New `--backend local` runs plan ticks on a model installed on this machine, through your own `pi`: `agent-kit run-plan --backend local --model <source>:<id>`, with the id from `agent-kit models` (for example `omarchy:qwen3.8-27b-gufo` or `ollama:llama3.1:8b`). An Omarchy model reaches pi through `omarchy-models overlay pi <recipe>`, and a stopped Omarchy model that fits is started first with `omarchy-models start <recipe>`; Ollama, LM Studio and llama.cpp models get a temporary provider extension with a placeholder key, removed after the tick. pi runs in rpc mode with no extensions but the kit's provider, no skills, no prompt templates, no project-local pi files, no session file, offline, and its own temporary agent directory, so nothing in `~/.pi`, `~/.config/omarchy` (apart from the overlay file Omarchy regenerates itself) or `~/.config/hypr` is written. HITL gates are answered in the same pi session, as on `claude`. The backend is explicit-only: `auto` never picks it, a missing pi, an unknown id or a model that does not fit stops the run with a message naming `agent-kit models`, `--on-limit` is refused with it, and a `tick` reviewer runs after a local tick only on a reviewer backend you named, so a local run never moves to a paid engine on its own. Small models may not finish a tick: a provider error, a prompt pi refuses, a non-zero pi exit, a tick with no `LOOP_TICK_RESULT` line and no to-do completed, or a `continue` tick that changed neither the plan nor HANDOFF, stops the run as a failed tick, never as a success; the loop does not check what HANDOFF says, and there is no turn or time cap, so stop a model that loops yourself. `agent-kit run <slash> --backend local` works the same way. Driver protocol 1.6.0 adds the `model_loading` event (`starting`, `loading`, `ready`, `failed`) while a stopped model starts. Details: `docs/consumer-configuration.md`, `docs/model-roles-capability-matrix.md`, `docs/driver-events-protocol.md`.
- New `agent-kit models [--json]` lists the text models installed on this machine, read-only: Omarchy recipes (`omarchy-models status --json`, when the command exists), Ollama (cloud and embedding tags left out), LM Studio and a llama.cpp server, all on `127.0.0.1` only, without following redirects. Each model has an id `<source>:<id>` (for example `omarchy:qwen3.8-27b-gufo` or `ollama:llama3.1:8b`), a label, its OpenAI-compatible `/v1` endpoint, a state (`running`, `stopped` or `not-fit`, with the reason) and whether it is runnable (pi on PATH and the model fits; a stopped Omarchy recipe counts, since a run starts it). A source that is missing, refuses the connection, times out (1.5 s) or answers with bad JSON gets a note and the others still list; the command exits 0 even when nothing answers. It never starts, stops or calls a model and reads no credentials. `--json` prints `{"schemaVersion":1,"models":[...],"sources":[{"source","ok","note"?}],"pi":{"found":...}}`. Details: `docs/model-roles-capability-matrix.md`.
- `agent-kit hook session-start --format pi` prints the session-start context as plain text for a pi session, with one added section that sets the approval path for pi, which has no question tool: one `HITL_GATE: <ask-id> | <label 1> | ...` line followed by the same labels as a numbered list, then wait; skip or cancel means stop; never `/git-prod` without the operator's explicit yes. `--format cursor` (the default) and `--format claude` print exactly what they printed before, an unknown value still falls back to `cursor`, and a failure still prints the one-line notice with exit 0. New `agent-kit paths [--cwd <dir>] [--json]`, read-only, prints the kit root and its slash-command and skill directories as absolute paths (`{"schemaVersion":1,"kitVersion":...,"root":...,"commands":...,"skills":[...]}`; `commands` is `null` and a skill directory is left out when it does not exist), so a host adapter can read commands and skills in place without naming the kit's folders. The root is the nearest folder with `.cursor/agent-kit.json`, searched upward and no further than the git root; outside a kit it exits 1 with the reason on stderr and nothing on stdout.
- The CLI npm package is now also a pi package: it ships one pi extension (`pi/agent-kit.ts`, listed under the `pi` key with the `pi-package` keyword) that brings the kit into pi. In any folder with a kit, a pi session gets the kit's slash commands and skills, read in place from the repo, and the session-start rules in its system prompt (a named `agent-kit` section). pi skips a command whose frontmatter is not valid YAML. Arguments typed after a kit command, as in `/run-plan foo.plan.md`, reach the agent as an `ARGUMENTS:` line. `/agent-kit [path]` points the bridge at another folder; run `/reload` afterwards for its commands. The extension asks the `agent-kit` on your PATH where the kit is, runs no code from the repository and adds no files to it; if the CLI is missing, fails, times out or is too old for the bridge, pi keeps working with one warning (shown in the pi terminal UI, not in `--print` runs) and no kit context. Install it only when you want it: `agent-kit pi install` runs `pi install npm:@dadado/agent-kit-cli@<this CLI's version>` in your user pi settings (`--local` for this project's `.pi/settings.json`; when pi refuses because the project is not trusted, the command says so and you can re-run with `--approve`, which pi applies to that one command only; `--dry-run` prints the command), says so and exits 0 when that exact version is already configured (with `--local`, pi shows project packages only with `--approve`, so without it that check is skipped), replaces another configured version, and prints the `pi remove` line; `agent-kit pi remove` undoes it. `install`, `update`, `doctor` and headless runs never install it. Guide: `docs/pi-kit-surface.md`.

### Fixed

- A plan tick that ends with `LOOP_TICK_RESULT: continue` but did nothing no longer counts as done. `agent-kit run-plan` hashes the active plan file and `.cursor/HANDOFF.md` before each tick; a `continue` tick that lowered no pending count and left both byte-identical stops the run with exit 1 and `run_end.reason` `tick reported continue without progress`, and `--land-on-gate` lands it as a failure. `agent-kit countdown` reports it as Circuit's Dead (exit 3, `outcome` `broken`, the reason names the cause) instead of exit 0 `completed`, and the landed note makes the next fires wait with exit 2 until you triage it, so a small model that describes the run-plan steps in prose without calling tools no longer spends a timer's whole fire cap. A to-do that stays `in_progress` across ticks and writes HANDOFF keeps running. Plan ticks only, on every backend; `--job review` and other dispatched slashes are unchanged. Driver events and the protocol version are unchanged. Details: `docs/consumer-configuration.md`.
- `agent-kit countdown` no longer records a guessed cost for a model `claude` cannot price, for example a local model behind `ANTHROPIC_BASE_URL`: when a result event's `modelUsage` marks a model with `costBasis: "unknown"`, the job prints `cost unknown (claude reported $X)` instead of `$X`, and the fire's `cost_usd` is `null`, never a partial sum. The `AGENT_KIT_RESULT` line and each `.cursor/context/cost-ledger.ndjson` line gain two fields at the end: `cost_usd_reported` (every figure the sessions reported, priced or not; equal to `cost_usd` on a priced fire) and `cost_basis` (`"unknown"` or `null`). A budget wrapper that wants a conservative ceiling sums `cost_usd_reported`; the documented `jq` wrapper now does. Mission Control's live crew cost leaves an unpriced figure out. Details: `docs/consumer-configuration.md`.
- `/archive-plan`, `/backlog-cancel`, `/cancel-plan`, `/context-status`, `/resolve-conflicts` and `/review-pack` now load in hosts that read frontmatter with a strict YAML parser, such as pi, which skipped them silently because their description held an unquoted `: `. The descriptions are now quoted and their text is unchanged. The `context-librarian` and `security-reviewer` pack agents get the same fix. The Claude Code adapters that `install --claude` writes quote a description only when it needs quotes, so the other adapters stay byte-identical, and the slash catalog reads a quoted description without its quotes.

## [6.25.0] - 2026-11-28

### Added

- Consumer configuration documents the command shapes a self-started headless loop needs under `claude -p --permission-mode dontAsk` with a closed allowlist (start in the worktree root, one command per call, no `cd`, `&&` or pipes, prefix rules), so a night tick no longer stops on a denied compound command before it tests or commits.
- `agent-kit countdown` keeps a local cost ledger and can refuse a fire over budget. Every fire except a usage error appends one JSON line to `.cursor/context/cost-ledger.ndjson` (`at`, `repo`, `plan`, `todo`, `job`, `backend`, `model`, `cost_usd`, `input_tokens`, `output_tokens`, `exit`, `outcome`; `null` where unknown), and the `AGENT_KIT_RESULT` line gains `cost_usd` as its last field. The cost is what the job's agent sessions printed on their result lines: sessions add up, a later result of the same session is shown as `$X session total` and replaces that session's earlier figure (claude reports a running total), and a backend that reports no cost gives `null`, never 0. Token counts are not printed by the job and stay `null`. The ledger is gitignored (the installer adds the pattern; an older install gets a clone-local `.git/info/exclude` line before the first write), append-only and never leaves the machine; a failed write prints one warning and keeps the exit code. `--budget-remaining <usd>` refuses the fire before anything is fetched, with exit 2, `outcome` `needs-operator`, a `budget: ...` reason and a ledger line, when the value is 0 or less, or below `AGENT_KIT_CLAUDE_MAX_BUDGET_USD` times the ticks of the fire; a value that is not a number, or an empty one, is a usage error (exit 1). The consumer configuration guide has a wrapper that computes the night's remaining budget from the ledger with `jq`. `agent-kit run-plan` exit codes and driver events are unchanged (protocol 1.5.0).

### Changed

- `agent-kit countdown` now exits 5 (needs operator) when the tick ended because the agent requested a stop (`LOOP_TICK_RESULT: stop - <reason>`) while the plan still has to-dos, instead of 0. A stop when no pending or in-progress to-do is left stays 0, a gate stays 2 and Circuit's Dead stays 3. Every fire, refusals and usage errors included, now ends with one machine-readable stdout line, `AGENT_KIT_RESULT {"outcome":"ok|needs-operator|broken","reason":"...","repo":"...","plan":"...","todo":"...","exit":N}`, always the last line Countdown writes. Compatibility: a wrapper or timer that treated every 0 as "did work" now sees 5 on a stop; treat it like 2 (the documented systemd unit now has `SuccessExitStatus=2 5`). `agent-kit run-plan` still exits 0 on an agent stop and its driver events are unchanged (protocol 1.5.0).

## [6.24.0] - 2026-11-28

### Added

- `agent-kit installs` keeps a per-machine index of where the kit is installed, in `~/.config/agent-kit/installs.json` (`$XDG_CONFIG_HOME` respected, `AGENT_KIT_INSTALLS_FILE` overrides): path, `origin` remote without credentials, kit version, CLI version, last seen and a kind (`repo`, `worktree`, `fixture`, `factory` or `home`). `install`, `init`, `update` and `doctor` record the repo they ran in, silently, and a registry problem never fails them. `agent-kit installs scan [--root <dir>]...` finds `.cursor/agent-kit.json` under bounded roots (default `$HOME`, depth 5, at most 20,000 folders, skipping `node_modules`, build output and hidden folders except `.worktrees` and `.claude/worktrees`, never following symlinks). `agent-kit installs list [--json]` shows the rows and `agent-kit installs prune` drops the ones whose folder or manifest is gone. The index is never written inside a repo, and the repo's own manifest wins over it.
- `agent-kit doctor` reports install health in a new `install:` section, read-only: the global CLI against npm `latest` (both `@dadado/agent-kit-cli` and `@missionkit/cli`, binaries `agent-kit` and `missionkit`); a CLI living inside a per-version node dir of mise, nvm, nvm-windows or fnm, whose globals vanish on the next node switch, with one fix line per manager (for mise, the exact `~/.config/mise/config.toml` tool entry); a home-level install under `~/.cursor` older than the repo's kit, naming its paths without moving them; and a semver `registry.ref` pin older than the CLI, with `agent-kit update --ref`. Volta, Homebrew and system node are not flagged. The npm lookup is skipped under `CI` or with `updateCheck.enabled: false` and fails open when offline. Doctor writes the result to `.cursor/context/install-health.json` (gitignored), and Mission Control Health shows it as an Install group, outside the seven workspace checks (`dashboardDataVersion` 1.14.0).
- An update notice, on by default and check-only. At most once a day (cached in `update-notice.json` next to `installs.json`) the CLI asks npm for `latest`, and on every session it compares each registered `repo` and `home` install with the CLI (worktrees, fixtures and the factory are left out). When something is behind, sessionStart adds one line naming the command, for example ``Agent Kit: CLI 6.19.1 < npm 6.22.0 (`npm i -g @dadado/agent-kit-cli@latest`); 9 installs behind, oldest v3.0.0 at ~/x (`agent-kit update --all`).``, and Mission Control Health shows one Updates card with the count and the oldest install (`dashboardDataVersion` 1.15.0; a broadcast snapshot carries no path). A CLI inside a per-version node dir points at `agent-kit doctor` for the install that survives a node switch. It is silent when everything is current, off under `CI`, with `updateCheck.enabled: false` or with `AGENT_KIT_NO_UPDATE_CHECK=1` (or `NO_UPDATE_NOTIFIER=1`), and a failed npm lookup is skipped silently until the next day (installs behind the CLI are still reported). It never applies anything.
- `agent-kit update --all` updates every repository in the install index in one pass, and only when you type it: it refuses without a terminal (stdin and stdout must be a TTY) and inside an agent session (Claude Code, Cursor agent, a headless or plan-loop run), and `--yes` does not lift either. It first stops when the CLI is not the npm `latest`, because the update stamps the CLI's version. Then it prints one plan table (current and target version, pre-prod branch and how far behind origin it is, dirty kit files, queue lease) with a skip reason per row: current, worktree (`--include-worktrees` to include them), fixture, factory, home install, live writer, diverged pre-prod branch, dirty kit files, a major jump that needs a single-repo `update`, or a `chore/kit-X.Y.Z` branch that already exists. After one confirm, each repo in turn fast-forwards its pre-prod branch (`staging`, else the default branch; never a rebase), branches `chore/kit-X.Y.Z`, applies the update, commits only the kit files it wrote, pushes and opens one PR (`gh`) or MR (`glab -R host/group/repo`); a repo without a remote gets the branch and commit only. A summary table lists the links and per-repo errors; one failing repo does not stop the others, a rerun skips what is already open, and nothing is ever merged.

### Changed

- The shell guard (`agent-kit guard shell`, used by the Cursor and Claude hooks) now lets `git restore --staged <path>` through: it only resets the index and keeps the edit. `git restore <path>`, `--worktree` / `-W`, and `git checkout -- <path>` stay denied, and `git checkout --theirs` / `--ours <path>` is now denied with or without `--`. Every denial now ends with what to run instead (for example `git stash`, `git restore --staged <path>`, `git reset --keep <ref>`, or a working branch and a PR into staging). A merge whose PR/MR base the guard cannot resolve names the literal `-R` form for its forge (`gh pr merge <n> -R owner/repo` or `glab mr merge <n> -R host/group/repo`).
- `updateCheck.enabled` now defaults to `true`: the check only notifies, and `install` and `doctor` take the npm answer from the same daily machine cache instead of stamping `.cursor/context/config.json`. Set `updateCheck.enabled: false` to turn it off. `updateApply.auto` still defaults to `false`; apply stays the `/update` confirm or an explicit `agent-kit update`.
- The commands catalog contract (`docs/mission-control-embedding.md`) now says a host runs a catalog row with its context, and that `/git-prod` and `/kit-prod` are interactive only rather than never runnable: a host may open them in a session you drive, after its own confirmation, and their production gate inside that session is the yes. Colony does this from its palette, menus and buttons.

- Getting started now has one row per node manager (mise, nvm, nvm-windows, fnm; Volta, Homebrew and system node are not affected) with the fix that keeps `agent-kit` on `PATH` across node upgrades, notes that the mise entry was checked with mise 2026.11.10 on Linux only, and documents the default-on update notice and `agent-kit update --all`. `/update` points the operator to `update --all` when several repos are behind, and the Ubuntu bare-metal guide and README link the node-manager install.
- The stack and language rules (`cursor-skills-general`, `-api`, `-devops`, `-integrations`, `-mobile`, `-node`, `-php`, `-python`, `-testing`, `-webdesign`) and the matching community skills (`cursor-skills-api`, `-integrations`, `-mobile`, `-node`, `-php`, `-python`, `-webdesign`) are rewritten as short guidance written by the kit, with no third-party text. File names, skill ids, globs and `alwaysApply` are unchanged, so existing installs keep working and `agent-kit update` replaces the content in place. `categories.md` now lists the `api`, `language`, `mobile` and `web` categories those skills already used.

### Removed

- The `cursor-skills-groovy` rule and community skill, whose origin could not be shown. `agent-kit update` deletes an unedited installed copy, keeps and reports an edited one, and drops `cursor-skills-groovy` from `skills` in `.cursor/agent-kit.json`.

### Fixed

- `/run-plan-all` queue rewrites (`.cursor/scripts/run-plan-all-consolidate.sh --rewrite-queue`) no longer erase HANDOFF history. Plan, Mode, Last updated, Queue cursor and Queue status keep their `· antes:` trail with the new value in front, old Queue outcomes rows that are not carried forward move to a `Queue outcomes anteriores` bullet instead of being deleted, and the dry-run prints every line the apply would remove or add. `agent-kit handoff` keeps the prior-outcomes bullet when it regenerates the HANDOFF.
- The `/update` troubleshooting fallback is now `npx -y @dadado/agent-kit-cli update` instead of `pnpm exec agent-kit update`, which only worked inside a repo that lists the CLI as a dependency.
- `agent-kit update`, `diff` and `install` now accept a manifest that still lists a pre-rename L1 pack id (`gestao-projeto`, `gestao-contexto`, `engenharia-arquitetura`). The id resolves to its English pack, and `update` and `install` rewrite it in `.cursor/agent-kit.json` with one line per rename. A pack id the registry does not ship is now a named warning with the next step (`diff`, `update`) or a clean error (`install --pack`), instead of `Pack '…' not found in registry.` with a stack trace.

## [6.23.0] - 2026-11-24

### Changed

- `agent-kit conflicts propose` no longer verifies by default. Verification runs the model's resolved file and the files the merge brought in, before anyone has reviewed them, unsandboxed, with your environment and network, so it is now opt-in: pass `--verify` for a branch whose code you trust. `--verify-cmd` without `--verify` exits 1 instead of being ignored, and a skipped verification reports `not requested (pass --verify to run it)`. Colony always passes `--verify` or `--no-verify` explicitly and its box starts unticked, so the conflict window behaves the same with any kit version.
- Getting started explains how to keep the CLI on `PATH` with mise when node follows `latest` (the Omarchy default): an `npm i -g` global disappears on the next node patch, so the guide gives the mise tool entry that works (`allow_low_downloads` and `minimum_release_age` are both required) and the README links to it.

### Fixed

- `agent-kit update` no longer rewrites L0 while another live session holds the queue lease: it exits 1 with the same `Queue lease held:` holder line as `agent-kit queue lease` (`--force` applies anyway, as an operator choice). `/git-staging` and `/kit-staging` run that check before any git write and stop on a held lease, and a `/run-plan` tick stages only the files it wrote (`git add -- <paths>`, never `git add -A` or `git add .`), leaving another session's dirty paths alone. Closes the rest of a consumer report where a headless loop and an interactive session collided on one tree.
- `agent-kit install` and `agent-kit update` now ship `.cursor/context/templates/command-worker-prompt.md`, the worker prompt that `/agent-kit-onboard`, `/backlog-add`, `/start-project` and `/run-plan-all` tell the agent to fill before delegating a scan. Consumers never received it, so every delegated scan fell back off-contract. The fallback wording now also covers a missing template, and a test fails when an L0 command, skill or rule cites a template that L0 does not ship.

## [6.22.1] - 2026-11-24

### Fixed

- Mission Control Health no longer reports a healthy first run as degraded. A fresh workspace (no plan, no HANDOFF, no memory yet) now reads "Not started" and leads with a "No plan yet" card that copies `/start-project` for the chat. Commands count a Mission Kit plugin installed in Cursor or Claude Code, not only `.cursor/commands/`, so `/run-plan` working from the plugin is shown as working. A repository without commits is a warning ("No commits on main") with its own copy-only fix, and a missing `config.json` means defaults, not a failure (only a `config.json` that does not parse is degraded). Agents get a real check: files without `name` and `description` frontmatter are named as a warning. Every check now says what it found and where. The snapshot adds `severity` and `detail` per check (`dashboardDataVersion` 1.13.0); the `ok` field keeps its meaning.

## [6.22.0] - 2026-11-23

### Added

- Model roles: the reviewer role now runs. `roles.reviewer` in `.cursor/context/config.json` (or Mission Control **Config** > Model roles) says whether reviews run and when: `scope: "plan"` reviews once when a plan finishes, as before; `scope: "tick"` reviews after each tick of `agent-kit run-plan` and stops the run when the review has findings, which land as a ticket for you to read; `scope: "off"` or `enabled: false` turns reviews off, also when `externalPlanReview.enabled` is true. The reviewer's `backend`, `model` and `advisorModel` are read before the older `externalPlanReview` keys, which keep working. `agent-kit run review-pack` and `agent-kit countdown --job review` use the reviewer backend and model when you pass no flag.

### Changed

- External plan review: a reviewer of the same model family as the implementer is now allowed. Only the identical model is refused: the same id, Auto against Auto, or an alias such as `opus` against any Opus id. A different model of the same family runs with one warning line, so Opus can build and Fable or Sonnet review on a single Claude subscription. `--dry-run` shows the outcome as `same-model-refuse` and `same-family-warn`.
- External plan review: the reviewer is compared with the model that did the work. `agent-kit run-plan` passes the model its ticks ran on, and the launcher otherwise reads `roles.worker.model`. Before, the implementer counted as Auto unless you stamped it by hand, so a run with `--model sonnet` could be reviewed by Sonnet without a word.

## [6.21.0] - 2026-11-23

### Added

- Field Report: a per-plan verdict for finished plans that have nothing left to review. `/field-report-resolve attention:cadence:<windowId>` now asks about each such plan before it decides anything about the window: `Delivered nothing`, `Superseded` or `Keep owed`. It asks for plans classed `partial-parked` or `superseded-or-rewritten`, and for any plan you name by basename after the cadence id. `Delivered nothing` and `Superseded` record the plan in `.cursor/context/field-report-plan-verdicts.json`, a local file to keep out of git like the dismissals file, and the plan stops counting as unreviewed in this and later cadence windows, so you no longer have to hide a whole window to silence it. A verdict is written only from your answer, never from the classification alone, and an existing untriaged review of that plan still shows. `field-report-cadence-bump.sh classify` lists the recorded verdicts; delete a row to undo it.

## [6.20.0] - 2026-11-22

### Added

- Gemini CLI extension: the public repository now carries a root `gemini-extension.json` with the same name, description and release version as the Agent Plugins `plugin.json`, so `gemini extensions install https://github.com/agent-kit-startup/agent-kit` loads the core skills from `skills/`. Skills only: no slash commands, sub-agents or guard hooks; the full kit still installs with `agent-kit install`. Public sync generates the file on every release, and a CI test fails when it drifts from its sources or is committed by hand.

### Changed

- The Codex plugin (`.codex-plugin/plugin.json`) uses the square 1024 x 1024 Mission Kit icon as its `interface.logo`, since the OpenAI plugin directory takes only square logos. The HOL Registry takes its avatar from this manifest, so it should show the same icon once it reads the new release.

- `/dashboard` and the getting-started guide now say where Mission Control opens in Cursor: one tab in Cursor's own browser, which you can split right to keep beside your code, or a pane beside the chat in the Agents Window.
- `agent-kit conflicts propose --help` and the configuration reference now say what verification does: it runs your validation and test commands on the model's text and on the files the merge brought in, before anyone has reviewed them, unsandboxed, as you, with your environment and network. `--no-verify` skips it.
- `agent-kit conflicts propose`: the temporary verification worktree has no dependencies installed. When verification fails and `node_modules` is still missing, the verification note now prints a ready `--verify-cmd` that installs first, frozen to your pnpm, npm or yarn lockfile and served from the local cache when it can be, then runs your verification commands. `--help` and the configuration reference show the same recipe.

### Fixed

- The Claude plugin directory package (`claude-directory/`) no longer documents a download-and-run command. `/dashboard` named `npx @dadado/agent-kit-cli dashboard` and piped a `curl` into `node`; the directory can hold or refuse a version with such a command from an organization that is not Verified. `/dashboard` now names `agent-kit dashboard` and points to the install instructions, and public sync refuses to publish a package file with `npx`, `pnpm dlx`, `bunx`, `uvx` or a download piped into a shell or interpreter.
- `.cursor/scripts/field-report-cadence-bump.sh` no longer crashes with `ERR_MODULE_NOT_FOUND` in installed projects. It loaded `dashboard/lib/semantic-model.mjs` from the project root, which exists only in the Agent Kit repository, so every `/run-plan` tick close and `/run-plan-all` queue end printed a stack trace and never bumped the Field Report cadence. It now loads the module from the installed `@dadado/agent-kit-cli` package (found through the `agent-kit` on your PATH, then `npm root -g`). When no installed CLI has the module, or the CLI is older than the script, it prints one warning line and exits 0, skipping the cadence step.
- `agent-kit conflicts` keeps the base of a conflict when git folded two nearby conflicts into one hunk, for example two changed lines with only a blank line between them. The base now comes from the index stages, matched by content, instead of `base from none`, so Colony's conflict window shows its base pane for that file too. A hunk edited since the merge still gets no base.
- Hooks no longer fail silently when the `agent-kit` on your PATH is found but cannot run, such as a mise shim with no agent-kit installed for the Node version active in that workspace. The hook adapters used to hand over to that CLI, so it exited 1 with only an error on stderr: Cursor got no session context and ran shell commands with the guard off, without saying so. Now every Cursor hook exits 0 with its fail-open answer. The session start explains that hooks run in degraded mode, names the CLI path that failed and how to fix it (install the CLI for that Node, then `mise reshim`, or add it to the project). The shell guard allows the command and says it is inactive. In Claude Code the SessionStart hook prints its degraded-mode text in this case too, and names the cause once `agent-kit update --claude` refreshes `.claude/settings.json`; the Bash guard hook stays silent there and never auto-approves a command. Working CLIs answer exactly as before, and the CLI still runs once per hook call.

## [6.19.1] - 2026-11-18

### Fixed

- The `claude-directory/` package for the Claude plugin directory now lists only the plan, build, review, ship and keep routine: 13 commands, 3 agents and the `clean-code` skill, each with a description of what it does for you, grouped by stage in its README. Their frontmatter keeps only standard Claude Code keys, which the directory requires from organizations that are not Verified (it refused the 6.19.0 package for the kit's own keys). Installs from the repository marketplace keep every command and the hooks.
- The Cursor and Codex plugin listings link their website to https://agent.missionkit.io/, the Agent Kit site, instead of the Mission Kit suite home.

## [6.19.0] - 2026-11-18

### Added

- The public repository has a `claude-directory/` folder: the Claude Code plugin as the Claude plugin directory lists it, with skills, slash commands, subagents and a README, and no hooks or scripts. Submit that folder to the directory. Installs from the repository marketplace keep the full plugin with its hooks.
- Agents check in before each question and each plan write. In headless and driver runs (`agent-kit run-plan`, `agent-kit run <slash>`, `agent-kit run-plan-all`) the CLI reads the lease right before it relays a gate: when another live session holds it, the gate is not offered and the run stops with `stop.cause` `lease held` (exit `4`) and the lease line. In chats, the `/run-plan`, `/continue-plan` and `/run-plan-all` contracts and the HITL skill now say to run `agent-kit queue lease` before each Ask and before each write to HANDOFF `Plan`, `Next to-dos`, queue fields or a plan's to-do status, and to stop and report the line when another live session holds it (an older CLI without the subcommand prints its usage instead, and the check is skipped). An interactive out-of-queue run marks a running or paused queue `held` and restores it at the end. Workers never reuse a worktree that `agent-kit sessions --live` shows a live process using.
- The `/run-plan-all` lease now covers every headless agent that may write plans. `agent-kit run-plan` (in a terminal or with `--events ndjson`) and `agent-kit run <slash>` for any slash that can write HANDOFF or plan files hold `.cursor/context/run-plan-all.lock` for the whole run, with the same heartbeat, stale takeover (one HANDOFF line) and signal handling as `run-plan-all`. While another live session holds it they do not start and exit `1` with a line naming the holder (pid, session) and `agent-kit sessions --live`. `countdown` holds nothing itself: the `run-plan` it starts does. Read-only slashes (`summary`, `context-status`, `tips`, `review-pack`, `resolve-conflicts`) take no lease. An agent started by the lease holder (its environment carries the holder's `AGENT_KIT_QUEUE_LEASE_SESSION` and, on Linux, it descends from the holder's process) runs under that lease instead of being refused; off Linux the variable alone counts. A `run-plan` or `run continue-plan` that starts while HANDOFF says `Queue status: running` or `paused` writes `held (by <plan>, <session>, <date>; was <previous>)` and puts the previous status back when it ends, unless someone changed it meanwhile.
- New sessions in Claude Code and Cursor are told who else is working in the same folder. When another agent is live (a `/run-plan-all` queue, a headless `run-plan`, another chat, an agent of the Colony engine), the session-start context gets a short "Other live agents in this workspace" block: the queue lease first, then up to five agents with pid, age and plan, and the worktrees a live process is using. The session's own processes are left out, and nothing is printed when it is alone. The block has a 3 second budget and a size cap, and never blocks the session.
- `agent-kit sessions --live` lists the agents running in this workspace right now, read-only: the `/run-plan-all` queue lease (who holds it and the plan HANDOFF shows), agent processes (Claude Code chats, headless `claude -p`, `cursor-agent`, `agent-kit run-plan`, `run-plan-all`, `countdown` and `run`, including the Colony engine) with pid, age and working directory, the worktrees of this repository that a live process is using, Claude transcripts written in the last 30 minutes and detached audit sessions. `--json` prints the same roster. Each source is optional: a missing `/proc`, `git`, `tmux` or `screen` becomes a note, never an error. Command lines are not printed.
- Mission Control **Config** has a Model roles section: worker backend and model, subworker model (with `auto` listed as reserved) and a per-`worker_type` map, plus the reviewer switch, scope (`off`, `tick`, `plan`), backend and models. Empty fields are not set. Saving rejects values a backend cannot honor (a worker model on `cursor-acp`, a subworker model on any backend but `claude`). The reviewer fields are stored for the coming reviewer role; reviews still follow the Audits section for now.
- Pick the worker backend and model once in `.cursor/context/config.json` under the new `roles` key instead of passing flags on every run: `roles.worker.backend` and `roles.worker.model` are read by `agent-kit run-plan`, `agent-kit run run-plan`, `agent-kit run-plan-all` and the `agent-kit countdown` tick job when no `--backend` / `--model` is given. A plan can override them in its frontmatter with `worker_backend` and `worker_model`. Order: flag, then plan, then config, then the old default. Each tick prints a `roles:` line with the backend and model it used and where each came from. A misspelled backend or a malformed model in `roles` stops the run instead of running the default backend, and a paid backend named in config (`codex`, `cursor-acp`, `openrouter`) never falls back to another one when its binary is missing.
- Subagent model on Claude Code: `roles.subworker.model`, or a per-task-type map in `roles.subworker.byWorkerType` (keyed by the to-do's `worker_type`), or a plan's `subworker_model`, sets `CLAUDE_CODE_SUBAGENT_MODEL` for the tick (and for the `run-plan-all` session's workers). Other backends print one warning and leave subagents alone. `auto` is reserved and not implemented yet. What each backend supports is in `docs/model-roles-capability-matrix.md`.
- Each plan in the Field Report review cadence now carries one evidence line: whether it is a parked plan with a finished slice or delivered work nobody reviewed yet, plus the PR refs and merge commits named in its to-dos. Write a to-do's `evidence:` as `<repo>#<n>` and `merged <sha>` (for example `my-app#42 merged 1a2b3c4d`) and the line picks them up; older plans with a bare `#n` still work. The Mission Control snapshot (1.12.0) ships these refs per to-do as `evidenceRefs`, never the evidence text.
- `.cursor/scripts/field-report-cadence-bump.sh classify` lists the plans the review cadence counts as owed, each with its evidence line. `classify --survival` also checks with `git blame` how much of what those merges added is still in the code, and flags a plan below half as superseded or rewritten. It runs only when you call it; opening Mission Control never runs `git blame`.
- `/run-plan-all` now has one owner per queue. While `agent-kit run-plan-all` runs (in a terminal or under an app such as Colony), it holds a lease file, `.cursor/context/run-plan-all.lock`, with its pid, its agent's pid, a session id and a heartbeat. A second `run-plan-all` on the same folder refuses to start while the first one or its agent is still alive, and names the process to stop. That also covers an agent left running after its window closed. A stale lease is taken over and noted in HANDOFF. `agent-kit queue lease` checks the lease without changing it (exit 1 while another live owner holds it). The installer adds the lock file to `.gitignore`.
- `agent-kit commands --json` (catalog 1.1.0) tells an app what each slash command takes and who it is for: `context` (`none`, `goal`, `plan`, `branch`, `pr` or `sha`, the one argument a host may pass after the slash), `interactiveOnly` (`/git-prod` and `/kit-prod` run only in a session you drive, never headless or from a driver) and `audience` (`meta` for commands that exist to build or ship the kit itself, such as `/review-pack` or the deprecated `/run-plan-loop`, so an app can hide them outside the kit's own repository). Each command file declares them in its frontmatter; a project command without them gets `none`, `false` and `user`, and older catalogs without the fields keep working.

### Changed

- The plugin listings for Cursor, Claude Code and Codex describe Mission Kit the way the new site does: plans, handoff, durable memory and staging-to-prod gates for long-term projects with your own coding agents, followed in Mission Control.

### Fixed

- The kit's Cursor subagents (`.cursor/agents/*.md`) no longer pin the retired `claude-sonnet-4` model: they use `model: inherit`, so they run on the same model as the agent that starts them.
- The Field Report review cadence no longer counts plans that delivered nothing as owed review. A finished or parked plan with no completed to-do (every to-do cancelled, or parked before any to-do finished) leaves the unreviewed set, and a parked plan with a finished slice is owed for that slice only.
- When `agent-kit run-plan-all` or `agent-kit run-plan --events ndjson` gets `SIGTERM` or `SIGHUP`, it now stops its agent before exiting. Before, the agent kept running on its own, for example after the app that started it crashed.

## [6.18.0] - 2026-11-15

### Added

- `agent-kit update --claude` prints a "Permissions changed" block listing each allow or deny row it adds to or removes from `.claude/settings.json`, and what keeps it safe. For the PR/MR merge allow rows that is the `agent-kit guard shell` hook (rule `pr-merge-protected-base`), which denies a merge into `main`/`master`/`prod`. If the file has merge allow rows but no guard hook, update prints a warning instead.
- `agent-kit doctor` warns when `.claude/settings.json` or `.claude/settings.local.json` allows a PR/MR merge without the PreToolUse(Bash) `agent-kit guard shell` hook. Without that hook, nothing stops a merge into `main`.

### Fixed

- `/git-prod` PR path: the step that reset local `main` no longer runs `git reset --hard origin/main`, which the kit's own shell guard denies. It now uses `git switch <staging> && git branch -f main origin/main`. `agent-kit promote rules` and `promote wait` are now labeled GitHub-only, and the GitLab path is documented: an MR with `squash=false` and `remove_source_branch=false`, plus a bounded MR-state poll.
- `/field-report-resolve`: a terminal plan lifecycle is no longer listed as a reason to dismiss an External-review report. It only clears agent-prompt rows. A report row moves to Review debt and still needs a triage heading or a follow-up plan.
- Agent Plugins package: the public tree now passes the awesome-copilot external plugin intake gates. The public `plugin.json` carries `version`, links in the generated `skills/` copies that leave the skill folder point at the public repository on GitHub, and the `clean-code` skill frontmatter is valid YAML again.

## [6.17.0] - 2026-11-13

### Added

- Claude plugin: `.claude-plugin/plugin.json` declares an `icon` (`.claude-plugin/icon.png`, 1024x1024 PNG of the Mission Kit marketplace mark), so `claude plugin validate` no longer warns `ICON_MISSING` and the Anthropic plugin directory can use it as the listing icon when the plugin is first submitted.

### Changed

- Websites: `missionkit.io` is now the Mission Kit suite home (Colony, Mission Control, Agent Kit CLI, Oligarchy), and the Agent Kit page moves to `agent.missionkit.io`. Mission Control share links (`https://missionkit.io/mc/open.html`) keep working.
- `homepage` in the npm package and in the Claude and Codex plugin manifests now points at `https://agent.missionkit.io/`.

## [6.16.1] - 2026-11-10

### Fixed

- Skills: the `dashboard-broadcast` and `docs-repo` core skills declare a frontmatter `name` equal to their directory (they declared `dashboard-broadcast-notes` and `Docs & Repo`), so clients that follow the Agent Skills naming rule, such as the Cursor plugin and the Agent Plugins `skills/` layout, list them. The registry copy of `docs-repo` gets the same name.

## [6.16.0] - 2026-11-10

### Added

- Oligarchy: the game's rules engine is on npm as [`@dadado/oligarchy-engine`](https://www.npmjs.com/package/@dadado/oligarchy-engine) 0.1.0 (Apache-2.0). It holds the rules as pure functions over the outcome ledger and takes the catalog as input; a generic placeholder catalog ships in `@dadado/oligarchy-engine/placeholder`. The game's own story, catalog and art are not in the package.
- Oligarchy: `oligarchy.missionkit.io/game/` has an Open in Colony link on the Briefing and on the end screen. It opens the game in the Colony app through `colony://play` and needs Colony 0.4.2 or later. If nothing opens, the install line sits next to the link and the trial still plays in the browser.

### Fixed

- CLI: `agent-kit queue gates` now reads the bulleted `Queue outcomes` rows that the queue itself writes. It used to report no deferred gates on those rows, so `--prompt` came back empty and Colony's driver chat showed nothing deferred.

## [6.15.0] - 2026-11-08

### Added

- Conflicts: `agent-kit conflicts` lists the unmerged paths of a merge, rebase, cherry-pick or revert, each parsed into hunks with ours, base and theirs (the base comes from diff3 markers, or from the index stages when the file has two-way markers); `--json` for tools. `agent-kit conflicts propose <path>` asks a no-tools agent session (`--backend claude` or `cursor-agent`, new L0 prompt `resolve-conflicts`) for one proposal per hunk. The session gets the three-way context and both sides' commit messages as untrusted data and runs in an empty directory outside the repository. A proposal that leaves a conflict marker, names a missing or repeated hunk, or rewrites the lines around its hunk is refused. The resolved file is verified in a temporary worktree with `stack.validationCommands` and `stack.testCommands` from HEAD's `.cursor/agent-kit.config.json`, or `--verify-cmd`. `--no-verify` skips the check. Read-only: the command never writes the file, stages, commits or pushes. Colony's conflict window uses it.
- Oligarchy: `oligarchy.missionkit.io/game/` serves a trial you can play in the browser: a random colony and sector, a starter pack of Logic, Compute and Rare Finds, and your save kept in this browser. When the pack runs out, the game shows how to install Colony to keep playing on real resources from your shipped work. The landing's Play buttons open it; `/game` answers 301 to `/game/`.

### Fixed

- Mission Control: the ship lane reads staging against main from the forge (GraphQL `Ref.compare`, in the same cached call) instead of local `origin/*` refs the collector never fetches; when the forge is unavailable it falls back to the local refs and says so. A release counts as pending only when staging holds a release-worthy commit: merge commits, the staging sync merge-back and docs- or memory-only changes no longer read as a release to close. A just-merged staging to main PR shows as merged, waiting on the tag or the staging sync, instead of "staging N ahead, no open PR". The snapshot gains `shipLane.compare` (contract 1.11.0).

## [6.14.0] - 2026-11-07

### Added

- Promote: `agent-kit promote wait --pr <N>` waits for the operator merge of a staging→main promote PR, read-only, with backoff from 30 s to 5 min, and stops at a cap (`promoteMergeWaitMs` in `.cursor/context/config.json`, default 60 min). At the cap the agent Asks `promote-merge-wait` (`Keep waiting` / `Show the merge box reason` / `Stop and hand off`) instead of polling forever. `/git-prod` (PR path) and the `/run-plan-all` ship lane use it. It never merges.
- Promote: `agent-kit promote rules --base <branch>` reads the branch rules of the promote base and prints each rule parameter the kit has no model for, by name (for example `pull_request.require_extra_approval_for_unattributed_changes`). GitHub can refuse a merge for such a rule while it reports `CLEAN` and every check is green. Advisory: no `gh`, no auth or an API error prints one note line and never blocks.

## [6.13.1] - 2026-11-02

### Fixed

- Tests: `pnpm test` passes again on a clone of the public repository. `packages/cli/src/docs/cancel-plan.test.ts` read the factory Claude adapter `.claude/commands/cancel-plan.md`, which does not ship to the public repository, so the v6.13.0 public build failed with `ENOENT`. The adapter assertions now run only when that file exists; the L0, `MODEL_INVOCATION_DISABLED` and run-catalog checks still run everywhere.

## [6.13.0] - 2026-11-02

### Added

- Landing: colony and oligarchy builds apply exact-match page transforms (the build fails when a design export drops the matched text) and ship media from a committed store that `pnpm landing:media -- --site <id>` generates: mp4 loops without audio, JPGs over 700 KB at 2400 px, smaller PNGs, a webp Mech Factory card and a hero poster. Build and `--check` only copy the committed bytes and never run ffmpeg or ImageMagick. Tonight's transforms: the Oligarchy landing's sign-in is GitHub-only and opens the Colony repository, so the page collects no email.
- Landing: `oligarchy.missionkit.io/` now serves the Oligarchy landing. The game page is offline until it runs on real events: `/game` and `/game/` answer 302 to the apex, the landing's demo shows a still, and its Play buttons lead to its Colony section. Site redirects can be exact (`RedirectMatch`), and verify compares the resolved `Location`.
- Landing: every `landing:*` script takes `--site missionkit|colony|oligarchy` (missionkit stays the default and builds the same bytes). The site table in `scripts/lib/landing-sites.mjs` gives `colony.missionkit.io` the Mission Kit Colony landing and `oligarchy.missionkit.io` the Oligarchy game page plus its landing at `/game/`, with staging on `colony-staging` and `oligarchy-staging`. Sync keeps only the site's pages and the assets they use and refuses unsafe zip entries; build precompiles each page's logic and self-hosts React, so no page requests another host; verify checks every page of a site, and for colony that `/install.sh` still answers 302; production promote for these two sites uploads per file and refuses without `--yes-production`. `getWebsite` now matches the exact domain.
- `/cancel-plan` cancels the active plan: after one confirmation, its open to-dos become `cancelled`, HANDOFF stops naming it as the active plan and the plan file stays under `.cursor/plans/`. It refuses while a `run-plan` or `run-plan-all` run is going on the plan and never picks the next plan. `/backlog-cancel` still handles Backlog rows only and now points to `/cancel-plan` for the active plan.
- Driver protocol 1.5.0: an app can end `agent-kit run-plan --events ndjson` at the next tick boundary by sending `{"type":"stop_after_tick"}` on stdin at any time. The running tick finishes untouched (the agent is not interrupted and no answer is invented), `tick_end` reports its real result, and the run ends with `run_end.reason` `stopped by request after tick <n>` and exit 0, so a later `run-plan` continues the same plan. At an open gate the message is the same as `stop` (exit 4); a gate that opens after the request is not offered; `run-plan-all` has no tick boundary and ends at its next gate (`docs/driver-events-protocol.md`, "Stop after the current tick").
- Mission Control snapshot 1.10.0: `rules` lists `.cursor/rules/*.mdc|*.md` by frontmatter (description, `alwaysApply`, globs, kit-managed), and `memory.decisionIndex` lists every decision record with its title, date, Status, tags and amend dates. A host such as Colony can now browse rules and decisions natively and open the file by its path; bodies never ship in the snapshot. `docs/mission-control-embedding.md` maps each Colony rail item to its snapshot data and actions.

### Fixed

- Shell guard: every rule now reads the command behind a shell reserved word (`do`, `then`, `else`, `elif`, `if`, `while`, `until`, `!`) and inside `bash -c` / `sh -c` / `zsh -c` / `dash -c`. Before, only the first word of each segment was read, so `for b in x; do git push origin main; done`, `if true; then git push origin main; fi` and `bash -c "git push origin main"` were allowed, and the same held for `git reset --hard` and the other git rules. A `gh pr merge` / `glab mr merge` in those positions now goes through the normal base check: a literal `gh pr merge <n>` into an unprotected base is allowed, one into `main`, `master` or `prod` is denied. A selector or repo that is not literal (`$n`, `"$PR"`, `$(…)`) is denied without looking up a base, and a merge run by `xargs` stays denied whatever the base. A script file run by `bash script.sh` stays out of reach of the guard.

## [6.12.0] - 2026-10-28

### Added

- Driver protocol 1.4.0: an app can pre-answer the `context-checkpoint` gate with `Continue queue` from an operator setting by sending `"source": "policy"` on the `hitl_reply`. The run records it as `policy pre-answer 1`, never as an operator reply, and refuses a policy reply for any other gate or label with a protocol-error stop. Every other gate still waits for the operator (`docs/driver-events-protocol.md`, "Policy pre-answers"). The `hitl_gate` event now carries `usage`, the tokens the session reported up to the gate, so an app can check a per-run token budget before it pre-answers.

## [6.11.0] - 2026-10-27

### Added

- `agent-kit queue gates` prints the operator gates the last `/run-plan-all` queue deferred, read from HANDOFF with no agent and no model call: the plan, the gate and the Asks it names (`--json` for apps). `--prompt` prints the relaunch command and resolution prompt.
- `agent-kit run-plan-all --note <text|@file>` adds an operator note (for example the `queue gates --prompt` output) to the session prompt after the command text, so a queue can be relaunched with what the operator already did. A note is context, never an answer: a note that contains a `HITL_GATE:` or `HITL_REPLY:` line is refused, and every gate still waits for the operator. Driver clients see no new event or field for the note.
- Driver mode reports token usage (driver protocol 1.3.0): `tick_end` and `run_end` gain `usage` (`inputTokens`, `cachedInputTokens`, `outputTokens`, `totalTokens`) for `agent-kit run-plan --events ndjson` and `agent-kit run-plan-all --events ndjson`, so an app can show a per-run token total and budget. The numbers are the backend's own (claude: every model of the session, subagents included; codex: the thread total); a backend that reports none (cursor-agent, cursor-acp) gives `null`. See `docs/driver-events-protocol.md` "Token usage".

### Changed

- `/run-plan-all`: a queue that ends with plans deferred on an operator gate no longer just lists the gates. After the final HANDOFF it asks once (`queue-end-gates`: `Resolve gates now` / `Print resolution prompt` / `Later`). `Resolve gates now` opens the Asks those gates name, waits for operator steps, then re-runs the plans whose gate opened in the same session, so the queue no longer has to be restarted from a new chat. `Print resolution prompt` prints the re-run command and one line per gate. Driver clients get it as one more `hitl_gate` before `run_end`.
- npm releases of `@dadado/agent-kit-cli` are published from the public repository `agent-kit-startup/agent-kit` with npm trusted publishing, so each version carries a provenance attestation (`npm view @dadado/agent-kit-cli@<version> dist.attestations`). The package's `repository` field now names the public repository.

## [6.10.1] - 2026-10-24

### Fixed

- Shell guard: `pr-merge-protected-base` now fails closed on a `gh pr merge` / `glab mr merge` it cannot resolve to a literal target. A merge inside a `for` / `while` loop body, after `then`, `else` or `!`, behind `xargs`, or inside `bash -c` / `sh -c` used to produce no target and was allowed, so it could merge into `main`; it is now denied whatever the base, with a message asking for a literal `gh pr merge <n>` at the head of its own segment. A literal merge into an unprotected base (the `/git-staging` path) still works, and `ALLOW_MAIN_PUSH=1` keeps the `/git-prod` escape. Text that only mentions the command (`grep 'gh pr merge'`) is denied too; a script file that runs a merge stays out of reach of the guard.
- Mission Control: with `Plan: none`, the terminal Flight Log no longer prints `All clear` over open HANDOFF Gaps. The Gaps stay the NOW residual, as in the web dashboard, and the `Plan: none` flight boundary still resets Earlier.

## [6.10.0] - 2026-10-24

### Added

- Mission Control snapshot 1.9.0: a read-only `outcomeLedger` field, the verified-outcome ledger a game panel (Colony first) renders. Each refresh folds what the kit already records into `.cursor/context/outcome-ledger.json` (gitignored): completed to-dos and passing test runs earn Logic, passing CI runs (not scheduled ones) and `v*` tags earn Compute, and a plan closed with every to-do completed and no open review gaps, a clean plan-termination review and a published release are rare finds. Entries are keyed by identity (plan and to-do, run id, tag, review head, test `HEAD`), so replaying history adds nothing and nothing earned is taken back. Lines of code, commits, tokens and time are never rewarded. The field also carries a flow streak from the mission timers. The `gh run list` rows now include the run id. Contract: `docs/mission-control-embedding.md`.
- Mission Control: a **Colony** section (More menu, `#colony`), a single-player game over the outcome ledger. A hex map turns from grey to green as outcomes accrue, and you spend Logic, Compute and Rare on buildings (Sapling Nursery, Atmospheric Purifier, IDE-Core Uplink and more) that finish after a real-time build. What you build stays in the browser (`localStorage`). Timers are evaluated when the panel refreshes, so nothing runs in the background. A streak of closed to-dos makes builds 25% faster. Ships four small images; the panel also works without them.
- `agent-kit outcome-ledger` prints the ledger totals (`--json` for the summary), and `agent-kit outcome-ledger test` runs the repository profile's `stack.testCommands` and records whether they passed in `.cursor/context/test-results.json`. It never guesses a test command: with none in `.cursor/agent-kit.config.json` it records nothing. `agent-kit install` adds both files to `.gitignore`.
- Engine artifact: each release now also publishes `engine.json` (the engine manifest, the same file as inside the tarball) beside `agent-kit-engine-<version>.tar.gz`, and lists it in `SHA256SUMS`. An IDE host such as Colony can read a release's driver protocol before downloading the tarball, to pick the newest engine inside the range it supports.

### Changed

- README and `install.md` now show the Claude Code plugin install line, `/plugin install agent-kit --marketplace agent-kit-startup/agent-kit` (Claude Code 2.1.275+, with the two-step form for older versions). The plugin carries the core skills only; `agent-kit install` still writes the slash commands and project files.
- The public repository is now also an [Agent Plugins 1.0](https://agent-plugins.org/specification) package: a root `plugin.json` and a `skills/` folder with the core skills, so GitHub Copilot (VS Code, Copilot CLI, the Copilot app), Codex and Antigravity can install Mission Kit's skills from the same tree. The Claude Code, Cursor and Codex plugin manifests are unchanged. The package has no hooks, so the HITL guard hooks still come from `agent-kit install` or the Cursor and Claude plugins.
- Engine artifact signature: once the engine signing key is configured, each release also publishes `SHA256SUMS.minisig`, a minisign signature of `SHA256SUMS` (verify with `minisign -Vm SHA256SUMS -P <public key>`). Colony checks it before it installs an engine.

### Fixed

- `agent-kit guard shell` (the Cursor and Claude Code shell guard) now also denies a forge API merge, `gh api` or `glab api` against a pull request or merge request merge endpoint, the branch merge endpoint, or a GraphQL merge or auto-merge mutation, whatever the base branch. Before, only `gh pr merge` / `glab mr merge` into `main`, `master` or `prod` were checked, so the API was a way around the rule. `ALLOW_MAIN_PUSH=1` still lets an authorized `/git-prod` through.
- Mission Control Git e CI/CD: a red or yellow Ship lane row is now marked by its border color instead of a colored bar on its left edge, in line with the no-left-bar rule for Mission Control lists.

## [6.9.0] - 2026-10-24

### Added

- Mission Control snapshot 1.8.0: a read-only `shipLane` field for the Git e CI/CD section. It lists the release ship lane as rows (release close, staging to main, tag, tag CI jobs, staging sync, npm, and in the factory checkout the public sync PR and public Release Latest), each green, red, pending or unknown with a copy-only next command, plus the open PRs with their base, stacking, mergeable state and failing checks (including `signature-scan`). The forge half is one `gh api graphql` call and one npm registry read, run alongside `gh run list` inside the existing snapshot budget and reused for two minutes; without `gh`, auth or network the rows read unknown and the snapshot still renders. Contract: `docs/mission-control-embedding.md` ("Ship lane").

### Changed

- Mission Control: the Git and DevOps tabs are now one section, **Git e CI/CD**, laid out as a bento grid: Ship lane, Promotion flow, Open pull requests, CI/CD pipeline, Deploy activity, Branch graph and Changed files. The Ship lane tile lists the release rows (release close, staging to main, tag, tag CI, staging sync, npm, public sync, public Release Latest) with one copy-only next command each, and needs an engine whose snapshot carries `shipLane` (1.8.0); older engines show an empty state. `#devops` and `#git-cicd` still open the section. The new copy buttons use one delegated listener instead of inline handlers.

### Fixed

- Mission Control Flight Log: HANDOFF text in the cards no longer shows raw `**` and backticks. `**bold**` and `` `code` `` now render as bold and code, after HTML escaping, and screen readers get the plain text.
- `agent-kit run-plan-all --events ndjson` no longer reports a phantom empty queue (`queue_state` with `total: 0`) when the agent rewrites HANDOFF while the driver is reading it. A blank HANDOFF is skipped and a queue change is reported only once two consecutive reads agree, so drivers such as Colony no longer see the queue flicker to empty mid-run.

## [6.8.0] - 2026-10-23

### Added

- `agent-kit run-plan-all --events ndjson`: the queue runner gets the driver mode `agent-kit run-plan` already has, so a desktop app such as Colony can run the queue and answer its gates without a terminal. stdout carries only NDJSON events (`run_start` with `command: "run-plan-all"`, `agent_event` / `agent_text`, `hitl_gate`, `log`, and `run_end` with the session's gate replies and stop), and answers arrive as JSON lines on stdin, including a gate the agent opens after a background task finishes. EOF, `{"type":"stop"}`, a line that is not JSON or a reply for another gate stop the run with exit 4; there is never a default answer. Driver protocol 1.2.0, additive: see `docs/driver-events-protocol.md` ("Queue runner").
- Queue runner driver mode: a new `queue_state` event (`cursor`, `total`, `current`, `status`) reports the HANDOFF Run queue, Queue cursor and Queue status fields at run start, whenever the agent changes them, and once more before `run_end`, so an app can follow the queue (including `held`) without parsing HANDOFF. It is read-only: the CLI never advances the cursor. `run_start.protocol` and `agent-kit engine-info` now announce driver protocol 1.2.0.

## [6.7.2] - 2026-10-22

### Changed

- Docs: `agent-kit commands` is now in the getting-started subcommand table and the consumer-configuration CLI table, and `docs/mission-control-embedding.md` has a "Commands catalog" section for IDE hosts: the catalog's fields, why `headless` is a hint and never permission to run, the run-or-copy rule, and what a host should show when the engine predates the catalog.

## [6.7.1] - 2026-10-22

### Changed

- The `/run-plan` tick contract now tells the agent not to hand-poll background tasks (`sleep` / `until` loops, `pgrep -f`, `gh pr checks` loops) and to wait for the completion notification instead. It names the trap behind a stalled headless tick: `pgrep -f <pattern>` matches the waiting shell itself, so the loop never exits until the tool timeout.

## [6.7.0] - 2026-10-22

### Added

- New `agent-kit commands` lists the workspace's slash commands with their descriptions; `agent-kit commands --json` prints a versioned catalog (`catalogVersion` 1.0.0, schema in `docs/contracts/commands-catalog.schema.json`) that IDE hosts such as Colony read for a command palette instead of keeping their own list. Each row says whether the command ships with the kit, is maintainer-only, or was added by the project, and whether the kit can run it headless. That flag is a hint for display only: a host still runs a command only if its own allowlist permits it.

### Fixed

- Mission Control no longer shows a running `/run-plan-all` queue as finished or queued. The plan named in the HANDOFF `Plan:` field now wins over a leftover row for it under Backlog or Parked plans. When `Plan:` still names a finished plan (for example a `/hotfix` mini plan) and the queue cursor plan has open to-dos, the queue cursor plan is shown as the current mission. `/hotfix` now hands `Plan:` back to the parked or queued plan when it finishes.

## [6.6.0] - 2026-10-22

### Added

- New `--backend openrouter` runs the plan loop through **Ori** (`ori claude`), OpenRouter's harness launcher, so a run can use OpenRouter models and billing instead of a first-party Anthropic account. Ori owns the credential (`ori login`); the kit passes it through and never stores it. Like `codex` and `cursor-acp`, the backend is **explicit-only**: `--backend auto` never picks it, and if `ori` is missing the run stops instead of falling back to plain `claude` — a silent fallback would spend Anthropic credit while the operator believes they are on OpenRouter. `--model` takes an OpenRouter model id (e.g. `deepseek/deepseek-v4.1-flash`).

## [6.5.1] - 2026-10-21

### Changed

- Mission Control opens in the **Bare Metal** skin by default (the neutral dark skin formerly called Cursor), with a neutral logo and favicon. **Legacy** stays available under More > Skins. A browser that had picked the old Cursor skin lands on Bare Metal and keeps it; a browser on Legacy stays on Legacy.
- New `docs/contracts/mission-control-skins.json`: the token sets of the Bare Metal and Legacy skins (shared tokens plus each skin's 9 surface colors, default skin, storage key), versioned, so another app can match Mission Control's look without copying the dashboard. A test keeps it equal to `dashboard/dashboard.html`.

## [6.5.0] - 2026-10-21

### Fixed

- Headless runs (`run-plan`, `run-plan-all`, `run` with the `claude` backend): a turn that ends with no gate while a background task is still running (for example the `/run-plan-all` re-synthesis PO worker) no longer closes the agent's input. The gate that the next turn opens now waits for the operator's answer instead of ending the run with `stopped: unanswered gate (child exited)`, exit 4.
- Headless `claude` runs no longer lose a background worker after 10 minutes. `claude -p` stops background tasks still running 10 minutes after the last turn (`Background tasks still running 10m after the last turn ...; stopping them`), which ended a `/run-plan-all` queue in the middle of a plan worker. The kit now starts the `claude` child with `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` (no ceiling) unless that variable is already set.

### Changed

- `/git-prod` and the git prod routine (`autogit/gitupdate.md` step 9.5): before pushing the first `v*` tag, run the project's release preflight when it defines one; a red preflight stops the release before the tag instead of leaving tag CI to fail after it.
- npm publish checklist and repository boundaries: a `v*` tag run without `NPM_TOKEN` now fails the publish job instead of passing green with no upload; the checklist records that npm trusted publishing (OIDC) does not run on self-hosted runners and that a private source repository gets no provenance.
- Mission Control opens in the **Bare Metal** skin by default (the neutral dark skin formerly called Cursor), with a neutral logo and favicon. **Legacy** stays available under More > Skins. A browser that had picked the old Cursor skin lands on Bare Metal and keeps it; a browser on Legacy stays on Legacy.
- New `docs/contracts/mission-control-skins.json`: the token sets of the Bare Metal and Legacy skins (shared tokens plus each skin's 9 surface colors, default skin, storage key), versioned, so another app can match Mission Control's look without copying the dashboard. A test keeps it equal to `dashboard/dashboard.html`.
- Docs name the two Mission Control skins, **Bare Metal** (default) and **Legacy**, across the contributing guide, persona and skin docs, configuration reference and design system, and link the skin token contract. The contributing guide's Skins section now covers Interface Skins instead of repeating the Agent Persona text.
- Repository boundaries: the public sync can run on a GitHub App installation token instead of a fine-grained PAT, with the setup order (App permissions, install, ruleset bypass, variable and key, then delete the PAT after one green sync); the PAT row now lists the `Administration: write` permission the sync already needed.

## [6.4.0] - 2026-10-20

### Added

- `agent-kit engine-info [--json]` prints the engine manifest: the CLI name and version, the supported Node range (`engines.node`), the driver events protocol version and the Mission Control snapshot schema version (`dashboardDataVersion`). A host that runs the CLI as a managed component reads it to decide whether it supports that build.
- Each release also publishes a platform-neutral engine tarball on its GitHub Release: `agent-kit-engine-<version>.tar.gz` with `SHA256SUMS`. It holds the same files as the npm package plus the runtime dependencies and an `engine.json` manifest (the `engine-info --json` output), so `node dist/index.js` runs from the extracted folder with nothing installed. npm stays a channel. `pnpm engine:artifact` builds it locally after `pnpm build`.
- `agent-kit sessions [--json] [--cwd <dir>]` lists the folder's saved agent chats, newest first: title, age, short id and the `claude --resume <id>` command that reopens each one. The title is the name you set, else the generated title, else the first prompt you typed. Mission Control has a matching **Chats** section whose rows copy `cd <workspace> && claude --resume <id>` (a web page cannot open a terminal). Claude Code sessions are read from `~/.claude/projects/`; Codex and Cursor say "not supported yet". The snapshot gains a `chats` field (`dashboardDataVersion` 1.7.0, additive; same object as `sessions --json`). Chat titles are private: a broadcast Mission Control leaves them out.
- The repository has a `.github/FUNDING.yml`, so GitHub shows a Sponsor button that opens the GitHub Sponsors checkout for `agent-kit-startup`. The **Sponsor Mission Kit** link on missionkit.io goes to the same checkout.
- Inside Colony, the session-start context now says that a Colony host is available: when `COLONY_HOST_CLI` is set, an agent that may not merge a PR, rerun failed checks or push a branch itself files `"$COLONY_HOST_CLI" request merge-pr <N> | rerun-checks ... | push-branch` and waits for the operator's click. `/git-staging` uses it for an operator-owed merge instead of stopping; a denial is final for the run.

### Changed

- Claude Code: `agent-kit install --claude` and `agent-kit update --claude` also add `gh pr merge` and `glab mr merge` to `permissions.allow` in `.claude/settings.json`, so the `/git-staging` merge step runs in auto mode instead of being refused by the auto-mode classifier as a merge without review. `agent-kit guard shell` (Claude and Cursor) now looks up the PR or MR base and denies a merge into `main`, `master` or `prod`, or into a base it cannot resolve; `ALLOW_MAIN_PUSH=1` lifts it as it does for the main push. The rows follow the deny rows' rules: written only by the `--claude` commands, recorded in `.cursor/agent-kit.claude-settings.json`, and a row you delete stays deleted. Plain `agent-kit update` prints the rows it would add.
- The security policy moved from `.github/SECURITY.md` to `SECURITY.md` at the repository root, where GitHub and plugin registries both look for it. It is the only copy. The README, contributing guide, docs index, Code of Conduct, support page, PR template and issue-template links now point at the root file; old `.github/SECURITY.md` links no longer resolve.

### Fixed

- Mission Control: muted text (`--text-muted`) now meets WCAG AA contrast (at least 4.5:1) on every `--bg-*` surface of both skins (primary, secondary, card and card hover). The Staging hygiene banner's path list, which sits on the yellow tint, moves to `--text-secondary`. The `legacy` skin moves from `#6d8094` to `#7f93a8` (the landing's value) and the `cursor` skin from `#6e6e6e` to `#8b8b8b`. Colony uses the same values.

## [6.3.0] - 2026-10-18

### Added

- `/git-staging` and `/git-prod` now stop when a commit's author or committer is a coding agent, the way they already stop on an agent trailer. `sh git-hooks/prepare-commit-msg --check-authors <base> [head]` reads the author and committer of every commit in the range and exits 1 listing each commit whose address is an agent identity (`noreply@anthropic.com`, `cursoragent@cursor.com`, the Copilot bot and the other agent mail domains of the trailer rule), with the fix: set your own identity, then `git commit --amend --no-edit --reset-author`. It matches the address only, so GitHub merge commits, Dependabot and people named Claude pass. It never sets an identity or rewrites history. `--list-authors` prints the patterns. The getting-started guide has a new section on setting your own commit identity in cloud agent sessions (environment variables, signing, the PR-body footer).

### Fixed

- `agent-kit install` now refuses to run when the CLI is older than the registry, as `update` already did. Before, it applied the newer registry content but stamped the older CLI version into `.cursor/agent-kit.json`, so a refused `update --claude` could be bypassed with `install --claude` and leave the manifest version wrong. `--allow-stale-cli` still skips the check (factory/dev only).
- The stale-CLI refusal from `install` and `update` now repeats the flags you passed (`--claude`, `-y`, `--cwd`, `--ref`, ...) in its re-run line. It also offers a one-off `npx -y @dadado/agent-kit-cli@<version>` form. Before, following the hint ran plain `agent-kit update` and silently skipped the Claude Code command adapters.

## [6.2.0] - 2026-10-16

### Added

- `agent-kit countdown`: a one-shot launcher for a cron line, a systemd timer or a CI schedule (never a daemon). Each fire fetches, then refuses to start while a gate exit from an earlier run is pending (it records `skipped <UTC stamp>` in `.cursor/context/gate-exit.json` and exits 2), on a dirty working tree (exit 3), or while an unmerged `gate-exit/*` branch has no marker entry (exit 2). Otherwise it runs one headless job with `--no-hitl --land-on-gate`: one `run-plan` tick by default (`--max-ticks`), or `agent-kit run <slash>` with `--job dispatch --slash <name>`. `--window-min` (default 120) and `--stall-min` (default 20, minutes with no output) stop a runaway job and end the fire as Circuit's Dead (exit 3), with the cause written to `.cursor/loop-logs/countdown-<stamp>.log` and landed as a gate-exit note. Exit codes: 0 completed, 2 gate exit pending or gate reached, 3 Circuit's Dead. `git-prod` and `kit-prod` are refused. Example cron and systemd units are in the consumer configuration guide.
- `agent-kit countdown --job review` (and `agent-kit run review-pack`): a review-only pass over the branches not merged into the base. The CLI builds a diff pack (commits and diff against the merge base, newest branch first) that leaves out the base, the remote default branch, `gate-exit/*` branches and `.cursor/gate-exit/`, branches whose changes are already in the base (including squash and rebase merges), and branches whose tip has not changed since the last completed review (recorded in the gitignored `.cursor/context/review-ledger.json`; `--include-reviewed` reviews them again). The pack is capped at `--max-pack-bytes` (default 98304) without ever cutting a branch: a branch that does not fit is listed as `not reviewed (too large: N bytes)` and smaller branches still go in; a branch whose full diff cannot be read is listed as `not reviewed (diff not readable)`. Known tokens are redacted before the pack is measured. One headless session on `claude` (no tools) or `cursor-agent` (`--mode ask`, sandbox on) reviews it from an empty temporary directory outside your repository, with the pack marked as untrusted data, using the new review-only prompt `.cursor/commands/review-pack.md`. A reply that starts with `REVIEW: clean` and lists no findings lands nothing and the fire exits 0; findings (or any other reply) land as a gate-exit note with a PR/MR (exit 2 until you triage it with `agent-kit ground-control`). The reviewed branches are never edited or committed to. Nothing left to review, or nothing that fits the ceiling, means no session and exit 0. `--max-pack-bytes` and `--include-reviewed` apply to `review-pack` only: `agent-kit run` rejects them for any other slash, and `agent-kit countdown` for any other job.
- `agent-kit ground-control`: morning triage for gate exits. `status` lists each pending operator ticket (Ask id and labels, the note's headline, the `gate-exit/<stamp>` branch and whether it is merged, the PR/MR URL) plus the runs Countdown skipped while it waited (`--json` for scripts). `accept <stamp>` clears a ticket only once its branch is merged into the base (a merge, fast-forward or squash merge counts), then deletes that branch; while it is unmerged it exits 2 and changes nothing. `discard <stamp>` closes the PR/MR when `gh` or `glab` is authenticated, deletes the branch and clears the ticket. It never merges and never promotes. `/start-project`, `/backlog-add`, `/continue-plan`, `/run-plan` and `/run-plan-all` now Ask about a pending ticket first (ask id `ticket`: `Read the ticket` / `Accept` / `Discard` / `Later`); unattended runs list the pending stamps instead of asking.
- Mission Control's Flight Log lists pending operator tickets at the top of the card (read-only): the note's headline, its Ask id, the `gate-exit/<stamp>` branch and whether it is merged, the PR/MR URL and the `agent-kit ground-control` command that closes it. A pending ticket never shows as "All clear". The dashboard reads the marker and the branches already fetched, so a refresh never touches the network; run `agent-kit ground-control status` to fetch. The snapshot (`dashboard/dashboard-data.mjs`, `dashboardDataVersion` 1.6.0) adds a `gateExit` field with the same rows, published in `docs/contracts/mission-control-snapshot.schema.json`.

### Changed

- The README shows the HOL Registry trust badge instead of the HOL guard badge. The guard badge measures HOL Guard adoption and read "Unprotected"; the trust badge shows the registry trust score.

### Fixed

- Run logs no longer show up as untracked files in your repository. The installer now adds `.cursor/loop-logs/` to `.gitignore`, and the runner drops a `.gitignore` of `*` inside that directory under every state root (before only under `AGENT_KIT_STATE_ROOT=.agent-kit`). Without it, the log of one `agent-kit countdown` fire made the next fire refuse a dirty working tree (exit 3) on every later run.

- The plan index (`.cursor/context/plan-index.json`, rewritten at every session start) no longer shows up as an untracked file in your repository, which made every `agent-kit countdown` fire stop on a dirty tree (Circuit's Dead, exit 3). The installer now adds it to `.gitignore`, and while your `.gitignore` does not list it yet, the CLI adds it to the clone-local `.git/info/exclude` (never committed) before writing it. The gate-exit marker (`.cursor/context/gate-exit.json`) gets the same fallback, so it no longer stays behind as an untracked file after triage.

### Security

- Forge tokens (`GH_TOKEN`, `GITHUB_TOKEN`, `GITLAB_TOKEN`, `GLAB_TOKEN`) are now redacted in every tick and run log (`.cursor/loop-logs/tick-*.log`, `run-*.log`) on every backend, with the same encoded forms (JSON-escaped, URL-encoded, base64) as the vendor keys. Before, only gate-exit notes, PR/MR bodies and the `countdown:` / `review:` lines elided them, so a session that printed `gh auth token` or its environment wrote the token to the log. `agent-kit countdown` now redacts the job's output line by line, so a token split across two output chunks is still elided, and `agent-kit ground-control` redacts its error lines too.

## [6.1.1] - 2026-10-15

### Fixed

- `--no-hitl` (`agent-kit run`, `run-plan`, `run-plan-all`) and `--no-open` (`agent-kit dashboard`, `dashboard broadcast`) now take effect. The argument parser reads `--no-<name>` as the negation of `<name>`, so the commands never saw either flag: an unattended run prompted at a gate instead of stopping with exit 4, and the dashboard opened a browser anyway.

## [6.1.0] - 2026-10-15

### Added

- `--land-on-gate` for `agent-kit run-plan`, `agent-kit run` and `agent-kit run-plan-all` (off by default): when an unattended run stops at an unanswered gate (`--no-hitl`, exit 4), is stopped by the operator, or fails, the CLI writes a note (marked `agent-inferred`, with the gate's Ask id and labels, the stop reason, a run summary and the log path) on a new `gate-exit/<UTC stamp>` branch. The branch is created from `origin/staging` (or the remote's default branch when there is no `staging`) in a temporary worktree outside your repository, pushed without force, and opened as a PR (`gh`) or MR (`glab`) when that CLI is installed and signed in; otherwise the CLI prints the branch and the command to open the review yourself. Your working tree is never written or committed: a dirty tree is reported, not cleaned. The gitignored marker `.cursor/context/gate-exit.json` records the pending gate exit. The landing never answers the gate. Tokens and the gateway address are redacted from the note, the PR/MR body and every printed line.

### Fixed

- The four Mission Control screenshots in the README now show on GitHub. They used markdown image syntax inside an HTML table, which GitHub printed as plain text.

## [6.0.0] - 2026-10-13

### Changed

- **Breaking:** The minimum Node.js version is now 22.12, because Node 20 has reached end of life. The CLI's `engines` field, `agent-kit doctor` and the Ubuntu bare-metal install helper all check for 22.12, and an older Node shows `TOO OLD` in `doctor`. CI runs on Node 22.
- Mission Kit is now open source under the Apache License 2.0 (`LICENSE`, `NOTICE`): free for any use, including commercial. This replaces PolyForm Noncommercial 1.0.0. Releases up to 5.18.0 keep the license they shipped with. The npm package, `package.json` and the Cursor, Claude Code and Codex plugin manifests read `Apache-2.0`.
- Contributions are taken under the Developer Certificate of Origin: sign off each commit with `git commit -s`. There is no CLA. See `docs/CONTRIBUTING.md`.
- `TRADEMARKS.md` says how the Mission Kit and Agent Kit names and the helmet logo may be used. A published modified version uses its own name and logo.
- The `sales@missionkit.io` contact is removed from the README, TERMS and PRIVACY.

## [5.18.0] - 2026-10-09

### Added

- Plugin installs now list five more core skills: `agent-kit-onboard`, `backlog-add`, `field-report-resolve`, `plan-external-review` and `plan-review-triage` each ship a `SKILL.md` that points to its existing `procedure.md` and command. The skills load only through their slash commands, and `agent-kit install` is unchanged.
- `agent-kit run-plan --events ndjson` (driver mode): apps, scripts and CI jobs can drive the headless plan runner over pipes with no terminal. stdout carries only NDJSON events (`run_start`, `tick_start`, `agent_event`, `hitl_gate`, `tick_end`, `log`, `run_end`) that wrap the runner's existing `TICK_PROMPT`, `HITL_GATE`, `HITL_REPLY` and `LOOP_TICK_RESULT` lines, and HITL answers come back as JSON lines on stdin (`{"type":"hitl_reply","askId":"...","reply":1}`). A gate no longer stops a piped run with "no TTY" in this mode; EOF, `{"type":"stop"}` or a malformed or mismatched answer still stop it with exit 4 and no default answer. Versioned contract: `docs/driver-events-protocol.md` (protocol 1.0.0). No new dependencies.
- `agent-kit run-plan --on-limit <backend>`: when a tick stops on a vendor usage limit, the next fresh tick continues the same plan on the backend you name (once per run, only when it is installed). Without the flag a usage limit now stops the run with a named `usage-limit` reason instead of a generic tick failure; driver events (protocol 1.1.0) carry it as `tick_end.limit` plus `backend` on every tick.
- `--backend codex` for `agent-kit run-plan` and `agent-kit run`: runs your installed, unmodified Codex CLI (`codex exec --json`) on an OpenAI API key (`OPENAI_API_KEY` or `CODEX_API_KEY`); your own ChatGPT sign-in only with `AGENT_KIT_CODEX_CHATGPT_LOGIN=1`. HITL gates are answered in the terminal or in driver mode and delivered by resuming the same Codex session. `--backend auto` never picks Codex.
- `--backend cursor-acp` (opt-in): runs your installed Cursor Agent CLI in its documented `agent acp` mode so HITL gates on Cursor are answered (terminal or driver mode) instead of ending the tick; Cursor's own multiple-choice questions are offered as gates too. Sign in with `cursor-agent login`; the kit never handles Cursor credentials. The default `cursor-agent` backend is unchanged.
- Mission Control can be embedded: a host page may define `window.__MISSION_CONTROL_ACTIONS__ = { perform(action) }` to receive each panel action as a typed `{ kind: "copy", ... }` record instead of the clipboard copy. The web dashboard keeps its copy-only default. Contract and content-security-policy readiness: `docs/mission-control-embedding.md`.
- Mission Control snapshot 1.5.0: the snapshot shape is now a published, versioned contract (`docs/contracts/mission-control-snapshot.schema.json`), and a new `runLogs` field lists your recent headless `agent-kit run` / `run-plan` logs (agent text, tick result, HITL gates and replies) without reading `~/.cursor`.
- `AGENT_KIT_STATE_ROOT=.agent-kit` keeps the headless runner's own files (`loop-logs/`, `loop.stop`) in `.agent-kit/` instead of `.cursor/` (the logs folder ignores itself in git). Plans, HANDOFF and the other kit files stay in `.cursor/`; the default is unchanged.

### Changed

- Headless runs now redact `CLAUDE_CODE_OAUTH_TOKEN`, `CURSOR_API_KEY`, `CURSOR_AUTH_TOKEN`, `OPENAI_API_KEY`, `CODEX_API_KEY` and `CODEX_ACCESS_TOKEN` (and their encoded forms) from the terminal, tick logs, driver events and errors, alongside the `ANTHROPIC_*` keys.
- Agent CLIs are found on PATH without shelling out to `which` (works on Windows, including `.cmd` shims). A `claude` newer than the last version the kit checked prints a warning; older than 2.1.259 still refuses.

## [5.17.0] - 2026-10-08

### Added

- `agent-kit update --claude` now also generates the `.claude/commands/*` pointer adapters, so Claude Code slash commands (`/run-plan`, `/handoff`, `/continue-plan`, ...) can be adopted after install without reapplying L0. It writes only `.claude/commands/*`, the Claude settings files and the shared managed-hash ledger, is safe on a dirty working tree, preserves hand-edited adapters and refuses symlinked targets. Plain `update` still never writes them.
- `agent-kit doctor` and `agent-kit status` run in a workspace folder (no kit of its own, but kit projects in its direct subfolders) now say "No Agent Kit here" and name the projects to run from, instead of readiness counts and a next step to install the kit. `doctor` writes nothing into that folder, and `--json` gains an additive `workspaceParent` field. Previously, opening Claude Code one level above your projects looked like an update had wiped the slash commands.
- `agent-kit doctor` and `agent-kit install` (without `--claude`) now say when `.claude/` exists but the kit command adapters are missing, naming `agent-kit update --claude`. Previously Claude Code showed only `/agent-kit` with no hint why.
- Claude Code plugin marketplace: `/plugin marketplace add agent-kit-startup/agent-kit` then `/plugin install agent-kit@agent-kit` installs Mission Kit's core skills. The repo now ships `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` and `.codex-plugin/plugin.json` (name, links, icon, screenshots), so plugin registries show Mission Kit instead of a bare `agent-kit`. Commands still come from `agent-kit install`.

### Changed

- `/git-prod` now says what to do when its agent-signature gate is red on a commit that is already merged on a protected `staging`, where no PR can reword it: stop, name the operator-owned options (an operator-run history rewrite, or an exception by SHA the operator records in an Accepted ADR) and wait. An agent may continue only when every red commit is a SHA the operator accepted, checked commit by commit; the scan commands and the hard stop are unchanged, and a PR body or an unmerged commit never gets an exception. `/git-staging` and `autogit/gitupdate.md` carry the same wording.

## [5.16.0] - 2026-09-30

### Added

- `agent-kit remote-issues`: read-only JSON list of remote dogfood issues (provenance label or `[Dogfood]` title prefix) on your own origin, GitHub via `gh` or GitLab via `glab`. Broad Intake reads it as part of the dogfood bucket; a missing CLI, missing auth or an offline host degrades to a note and never blocks intake.
- `agent-kit dogfood add` and `agent-kit dogfood file-issue`: file findings without an editor. `add` writes the dated note and appends the Unprocessed index for your lane. `file-issue --visibility private` opens an issue on your own origin (GitLab: confidential); `--visibility public` is factory-only, needs `--approve-public` and a clean hygiene strip. Every issue carries the `[Dogfood]` marker.

### Security

- **Shell guard closes several bypasses.** Newlines and a bare background `&` now split segments. Wrappers (`sudo`, `env`, `command`, `exec`, `nohup`, `time`), subshells and git global options (`-C`, `-c`, `--git-dir`, `--no-pager`, ...) are stripped before matching. An authorized main push accepts only benign flags, `git clean` flags are tokenized, and `@` counts as `HEAD`.
- **Claude Code permission backstops.** Headless `claude` ticks pass `--disallowedTools` for main/master pushes (including trailing flags, `+main`, `refs/heads/main` and any git global option before `push`), `--force` / leading `-f` / `+` refspec force pushes, `--no-verify` pushes and the promote skills. These glob rows are a best-effort backstop, not a refspec parser. Install merges matching `permissions.deny` rules into `.claude/settings.json` (union, never removing yours; attended `/git-prod` still works). Promote and destructive command adapters render `disable-model-invocation: true`.
- **Secret shapes.** The secrets scan and the shipped pre-commit check now catch `gh[pousr]_`, `github_pat_`, PEM private keys and Slack tokens. The pre-commit scans only staged additions and no longer passes a large diff after a match.
- **Path and host checks.** Contribute normalizes paths before the gate, so `rules/../../.env` is blocked. Mission Control rejects an unexpected `Host` header with 421. External review output and errors are redacted.
- **Visible fail-open.** When the CLI cannot be resolved, the Cursor shell hook still allows but tells the agent the guard is inactive.
- **Hooks resolve the right CLI.** Cursor hook adapters run the CLI with quoted arguments, so a repo path with spaces no longer turns the shell guard silently off, they prefer the project's own CLI over a global one (same order as `doctor`), and they still fail open with a message when the CLI needs a `node` that is not on the IDE's PATH.
- **No writes through symlinks.** Install and update refuse to read or write registry files through a symlink, including a symlinked parent directory that points outside the project. When that skips files, the command names them, exits 1 and does not record the new version.
- **Mission Control process list** shows only this workspace's processes, with secrets in arguments redacted, before anything reaches a LAN viewer.
- **CI hardening.** The workflow token defaults to read-only, and the landing dispatch input is validated instead of interpolated into a script.
- **Pre-commit secret check scans staged changes.** The shipped `check-secrets.sh` reads only lines added in the staged diff (all paths, including ones with spaces), matches the same token shapes as the secrets scan, ignores diff drivers, and cannot be passed by a large diff.
- **Registry source is visible.** When `.cursor/agent-kit.json` sets the registry URL, install, update, add, diff and contribute print it, and warn when it is not the default registry.
- **Claude Code shell guard.** Claude Code sessions run the shell guard through a `PreToolUse(Bash)` hook (`agent-kit guard shell --format claude`) that answers with a deny decision. It fails open when the CLI cannot be resolved, and the `permissions.deny` globs stay as a backstop. Enforcement in headless `claude -p` runs is not claimed yet.

### Fixed

- **Plan state reads HANDOFF first.** The loop resolves the active plan from HANDOFF (or the run queue) before any alphabetical pick, pending to-dos use the shared frontmatter parser, and CRLF plan files parse.
- **Completed plans leave the Backlog.** `plan-index` collapses exhausted plans into one retire line, and the run-plan contracts unlist a completed plan from `Backlog plans`.
- **`agent-kit handoff` keeps the queue.** Regenerating HANDOFF preserves Run queue, cursor, status, outcomes, Backlog and Parked fields.
- **Tick sentinel.** The loop reads `LOOP_TICK_RESULT` from assistant events only, so an echoed prompt can no longer fake progress.
- **`archive-plan` ships in L0**, `init` sets an exit code instead of exiting mid-hint, and personalization protects only customized targets.
- **HANDOFF excerpt.** Oversized inline JSON becomes an entry-count marker and machine lines are capped, so the SessionStart excerpt stays within budget.
- **Scanner.** A large repo no longer overflows the git buffer; unknown tracked files report as manual, and `.env.example`-style templates are not flagged.
- **Registry cache.** A cache left half-cloned by an interrupted run is cleared and re-cloned, and a refresh keeps a pinned ref instead of moving to the default branch.
- **Mission Control start** still recognizes a server started by the previous version, so an update no longer starts a second one.
- **Welcome colors.** An explicit color request wins over `CI`, and `CI=false` no longer disables color.
- **Manifest forward-compat.** An unknown top-level field in `.cursor/agent-kit.json` is a warning instead of an error and is kept when the CLI rewrites the manifest, so an older CLI reads a newer manifest without deleting its fields.
- **`doctor` reports the right CLI version** for local `node_modules/.bin` installs without reading the whole bundle.
- **Customized skill companions are detected.** Personalization now checks every file of a pack skill, not only `SKILL.md`, and diff/contribute share one list of managed targets with install.
- **Claude settings and adapters refuse symlinks.** `install --claude` no longer reads or writes `.claude/settings.json` or `.claude/commands/` through a symlink (including a symlinked parent directory); it names the skipped path and exits 1.
- **Consumer installs ship the signature gate file.** `git-hooks/prepare-commit-msg` is now part of the consumer L0 install and refreshed by `update`, so the `--check -` scan that `/git-staging` and `/git-prod` run as a hard stop no longer fails with a missing-file error on a fresh checkout. Installing the git hook itself stays optional. `doctor` warns when a kit checkout has no `git-hooks/prepare-commit-msg`. Fixes #89.

### Changed

- `agent-kit remote-issues` matches the generic `dogfood` label by default; add labels with `AGENT_KIT_REMOTE_ISSUE_LABELS` (comma list).
- **Faster hot paths.** CLI subcommands load lazily, `guard shell` skips git spawns for non-git commands, SessionStart runs its three network checks in parallel under a 6 s deadline, and Mission Control uses argv git calls with three fewer spawns.
- **Smaller always-on rules.** Always-apply rules drop from 35,817 B to 27,131 B (about 24% less context on every request), each now under 4 KiB and gated in tests. Memory entry formats moved to a template loaded only when writing an entry.
- **Less repeated work.** Stream sinks share one capped line splitter (no quadratic re-scan of long lines), the loop reads each tick's outcome from the watched stream instead of re-parsing the log, sync loads the managed-hash ledger once, readiness fixes run two scans instead of three, and Mission Control caches CI runs for 60 s and probes listeners with a cheap identity endpoint.
- **`update` reports new Claude deny rows and hooks.** By default it only prints what is missing from `.claude/settings.json`; `agent-kit update --claude` applies it. Applied rows are recorded in `.cursor/agent-kit.claude-settings.json` (commit it), so a row or hook you delete stays deleted.
- **`/run-plan-all` no longer freezes the queue on an operator-only step.** A plan that waits on a step only you can do (account checkout, host panel, credential) is recorded as `deferred-operator` with its gate, the queue moves on to the next independent plan, and the final status lists the open gates. Real dependencies, failing checks, risk stops and API limits still stop the queue; deferred plans are never shipped.

### Removed

- **Unreachable legacy `generateFromProfile` path** (and its hook generator). Install and init output is unchanged.

## [5.15.1] - 2026-09-27

### Fixed

- **Public build passes the ship-lane tests.** A release converge test now skips when its factory-only helper is absent, so the public repository build no longer fails on a missing module.

## [5.15.0] - 2026-09-27

### Added

- **Privacy and terms.** `PRIVACY.md` and `TERMS.md` state that Mission Kit collects no telemetry and ships under PolyForm Noncommercial 1.0.0. Commercial use needs a separate license (sales@missionkit.io).

### Changed

- **`/run-plan-all` waits out a lagging check.** After a green publish, an eventually-consistent row polls with bounded backoff. The queue asks at confirm, at a context checkpoint, and when a new failure shows up or the wait expires.
- **Plugin display name is Mission Kit.** The manifest `name` stays `agent-kit`. It links https://missionkit.io/ plus the privacy and terms pages.
- **HOL Registry badge.** The README shows the verified guard badge and a link to the public listing.
- **Landing release chip.** The hero shows a static `vX.Y.Z` link to the public releases page. The HOL Guard badge sits with the install links. There is no live GitHub release badge.

## [5.14.2] - 2026-09-25

### Changed

- **Forge vs local memory is documented.** Comms channel map and capability inventory state that GitHub Issues/PRs are contributor visibility, not HANDOFF or session memory (ADR Accepted).

## [5.14.1] - 2026-09-24

### Changed

- **`/git-staging`, `/git-prod`, and `/run-plan-all` are generic again.** Release steps that only apply to the kit's own maintainers are gone from the installed commands. Done after a promote means main pushed, tag pushed, and tag CI green, plus your project's own post-release check when it defines one.
- **`/run-plan-all` skips the release for a plan with no public changelog notes.** The queue moves on instead of cutting an empty release.

## [5.14.0] - 2026-09-24

### Changed

- **Maintenance release.** Maintainer-side tooling only. Nothing changes for people who install the kit.

## [5.13.4] - 2026-09-24

### Changed

- **The install overlay hash ledger matches the current kit files.**

## [5.13.3] - 2026-09-24

### Changed

- **CI actions are pinned to commit SHAs.** Dependabot covers GitHub Actions and npm.

## [5.13.2] - 2026-09-24

### Changed

- **Decision records have an active catalog.** New decisions still carry a Status. The active list lives in the decisions index. Fully superseded records can move to an archive and leave that list. The files stay in git history.

## [5.13.1] - 2026-09-24

### Changed

- **Beacon-class memory collectors stay out of Mission Kit.** Session capture into a second database, and an MCP store of that database, are not part of the kit. Reviewed errors and decisions still land through the memory loop.

## [5.13.0] - 2026-09-23

### Changed

- **Session starter keeps the run queue in view.** The SessionStart HANDOFF excerpt prefers machine fields (run queue, cursor, status, outcomes) when they sit past the first window. Two always-on kit rules are smaller, and the layers spec names which starter text is kit-owned versus parent-workspace or operator MCP.

## [5.12.4] - 2026-09-23

### Changed

- **Mission Kit account memory is specified, not shipped.** Shared decisions and errors can be an account-level source of truth later. Each checkout still owns its plans and HANDOFF. The claim matrix, capability inventory, and basic-vs-advanced notes describe that split. This release does not add a store.

## [5.12.3] - 2026-09-23

### Fixed

- **Public CI skips factory-only kit-command pins.** The docs contract still checks consumer L0 on every tree. Assertions that read `kit-staging.md`, `kit-prod.md`, or `public-sync.manifest` run only when those files are present.

## [5.12.2] - 2026-09-23

### Fixed

- **Factory `/kit-staging` and `/kit-prod` no longer reach consumer installs.** Marketplace sync excludes both command files. `agent-kit run` no longer lists `kit-staging`. Use `/git-staging` and `/git-prod`.

## [5.12.1] - 2026-09-23

### Changed

- **Public release sync squash-merges after the public build is green.** A failed public build is not merged. The job fails if the public repository did not update.

## [5.12.0] - 2026-09-23

### Changed

- **Mission Control Field Report read cap shares SoT with the surface cap.** `dashboard-data.mjs` sets `MAX_REPORT_FILES` from `MAX_EXTERNAL_REPORTS` so the filesystem scan and Field Report list cannot drift.
- **Plan-loop promote gates and cursor-agent argv share one SoT each.** `RUN_PROMOTE_BLOCKED` aliases `RESERVED_GATE_IDS`; `cursorAgentDispatchArgs` aliases `cursorAgentHeadlessArgs` (parity with the existing claude headless argv helper).
- **Kit and Cursor update-check prefs share config load and interval helpers.** `loadContextConfig` / `intervalElapsed` live in `lifecycle/context-config.ts`; install/init/update share `NON_INTERACTIVE_ROOT_ARGS` for `--yes` / `--force-root`.
- **Evidence ledger generators share frozen lane SHAs and cutoff.** `scripts/lib/evidence-frozen.mjs` is the SoT for file/history/artifact/authority/knowledge generators (hash helpers included).
- **Scanner context config and repository profile paths share one SoT each.** Safe-fixes uses `lifecycle/context-config` for `.cursor/context/config.json`; confirmed-lane readers share `scanner/paths.ts` `REPOSITORY_PROFILE_REL`.
- **Registry index, repository profile reader, and resolve-agent-kit hook paths share one SoT each.** `REGISTRY_INDEX_REL` covers client/resolve/install; personalization uses `REPOSITORY_PROFILE_REL`; hooks-health uses `RESOLVE_AGENT_KIT_REL`.
- **HANDOFF path, sessionStart prefs, and root-guard manifest share one SoT each.** `HANDOFF_REL` covers plan-index / session-start / default protected; sessionStart uses `loadContextConfig` plus readiness and manifest relative paths.
- **Capability inventory skills counts match on-disk `SKILL.md` and L0 overlay.** Inventory and layers-spec list `hitl-gates`, `dashboard-broadcast`, `llm-security-ops`, and L0 procedure pages; pin test fails on undercount.
- **`/git-prod` Claude lane operator Ask for main push method.** When the permission classifier blocks the agent push, Ask: `I pushed main` / `Open staging→main PR instead` / `Cancel`. Other lanes run the authorized push directly.
- **A finished `/run-plan-all` plan with no product diff does not stop the queue.** That plan skips its release and the cursor advances. The queue still stops when a real diff is not ready to stage, staging CI stays red, or the release is not done.

## [5.11.0] - 2026-09-22

### Changed

- **`/run-plan-all` ships one release per completed plan.** Confirming the queue with `Run as proposed` (or the other run labels) is the production yes. Each finished plan gets one version: minor when the staged commits include `feat`, otherwise patch. The next plan waits until that release is done. `Run plans only` does not promote.

## [5.10.3] - 2026-09-22

### Changed

- **One production confirm ships one version.** `/git-prod` and `/kit-prod` `Proceed with production deploy` covers one SemVer close, one annotated tag, and one promote. The next patch needs its own confirm. Hold (no new tag) stays available when the current npm package does not need to change. A pushed `v*` tag is still never force-moved.

## [5.10.2] - 2026-09-22

### Fixed

- **Public CI adapter size pins no longer list `.claude/commands` while the test file loads.** `describe.skipIf` still runs its callback, so v5.10.1 still threw `ENOENT` on public CI. The listing now runs only when that directory exists.

## [5.10.1] - 2026-09-22

### Fixed

- **Public CI size pins skip factory-only Claude adapters.** The `.claude/commands` size-budget suite no longer reads that directory when it is absent. Public-sync does not ship those adapters. Private checkouts still pin them.

## [5.10.0] - 2026-09-21

### Added

- **Mission Control live view on the run lane.** `agent-kit run`, `run-plan` and `run-plan-all` in a terminal now show the run as Mission Control instead of status lines: a Mission panel with progress bars (to-dos of the current plan; plans of the `run-plan-all` queue, read from HANDOFF without touching the cursor), a scrolling Flight Log of the same status lines, a Checklist of the queue or the plan's to-dos, and a Crew Monitor with the backend, pid, elapsed time, cost, turns and the tool in flight. A HITL gate is rendered inside the Mission panel with an input line: number or label replies, anything else is sent as `other`, an empty line, `skip`, `cancel` or Ctrl-C stops; `q` outside a gate stops the run with a `stopped-by-operator` record. The terminal is restored on every exit and the reply stamps and run summary print beneath the last frame. New `--plain` keeps the status lines; non-TTY, `NO_COLOR` and `CI` are always plain. No new dependency; `.cursor/loop-logs/` keeps the complete NDJSON.
- **Headless HITL relay: answer the numbered list from the terminal.** `agent-kit run`, `run-plan` and `run-plan-all` on the `claude` backend keep one `stream-json` session per run with stdin open: the prompt goes in as the first `user` event, a gate pauses the run, the terminal shows the ask-id and the options, and the operator's number or label is delivered as one `HITL_REPLY: <ask-id> | operator reply <n> | <label>` event that the child echoes into `.cursor/loop-logs/` (provenance) and the exit summary repeats. Empty line, EOF, `skip`, `cancel` or Ctrl-C write nothing and stop the run with a `stopped-by-operator` record; a non-TTY stdin stops the same way, never a default answer. New opt-in `--no-hitl` (CI) ends the run at a gate with exit code 4. Adapters and the `hitl-gates` skill now print a `HITL_GATE: <ask-id> | <labels>` line before every numbered list, with an id per gate; pre-sentinel lists are still detected from their wording and marked as a fallback. `cursor-agent` has no input channel: a gate there stops the run and says so.
- **`/qa` L0 slash.** Operators can test a release, reproduce a bug, or verify CHANGELOG feat/fix/chore claims against the install journey, tests, and hygiene. Playbook: `.cursor/skills/core/qa/`. No new L0 agent (`test-suites` stays pack `quality`). Reports pass/fail; residuals go through `/backlog-add`. ADR `2026-09-16_qa-l0-slash-no-new-agent.md`. Never `/git-prod`.
- **Cursor awareness feature-keyword digest.** `agent-kit cursor-awareness --check` compares changelog headings and slash commands to `docs/cursor-native-audit.md` and `docs/cursor-3-features.md`. A named surface missing from both files is an advisory gap. Check still never rewrites the inventory (`applyRecommended` stays false).
- **HITL gates core skill** (`.cursor/skills/core/hitl-gates/`). Kit-wide Ask questions contract, exact labels, and numbered-list fallback as path 1. Consumer L0 overlay ships `SKILL.md` plus `procedures.md` (tick, intake, queue SoT). ADR `2026-07-29_consumer-l0-overlay-agents-optional.md` unchanged.
- **Hosted harness paper (Proposed).** Factory extract, ACP client architecture, community incentive extension, basic vs advanced line, license-options research, and an implementation gate that is not satisfied. ADR `2026-09-17_hosted-harness-stateless-control-plane.md` stays Proposed and does not auto-supersede `2026-09-03`. Local ACP two-agent handshake recorded as FAIL (adapters not on PATH). No hosted service code.
- **Scanner recognizes Dart/Flutter and package-per-subdirectory monorepos.** `pubspec.yaml` joins the project markers, with a dart/flutter language branch (`flutter test` / `dart test`, `dart analyze --fatal-infos`, `dart format --output=none --set-exit-if-changed .`). When the repository root has no manifest at all, the scanner now scans one level of subdirectories for any known marker (skipping `node_modules`, `.git`, `build`, `.dart_tool`) and reports `workspaces: true` with each member path as evidence, so `purpose` stops defaulting to `documentation` for a repo whose packages live under `core/` + `app/`-style subdirectories. `.cursor/agent-kit.config.json#stack` also gains an operator-confirmed override, parity with `purpose` and `git.provider`: once set with a language and at least one command, it is the source of truth on every later scan. `quality.validation` readiness now also accepts a repeatable command parsed from GitHub Actions `run:` steps (regex-only, no new dependency) as evidence when the scanner's own stack detection found none.

### Changed

- **Cross-repo memory inventory.** A research note inventories existing ADRs, processed dogfood, and adjacent boards. Public five-layer matrix and capability inventory now name the per-checkout memory bound and reject a fleet HANDOFF board (ADR 2026-09-15). Hosted-harness stays adjacent-not-owner. No AgentStore product, hosted team-context store, or L1 memory-consolidation unlock. Leftover remote after merged PR #886 deleted.
- **Mission Kit landing hero copy refresh (zip 7 v2).** Centered H1 "Plan, build, review, and ship anything to the real world.", expanded lead (orchestration / memory / context / commands / rules / hooks / skills), Install Mission Kit and Watch Demo, video below CTAs. Public release pill remains Mission Kit 5.9.0.
- **SessionStart HANDOFF excerpt has a byte cap.** The context the `agent-kit hook session-start` adapter injects (Cursor `sessionStart` and Claude Code `SessionStart`, both formats) keeps the first 60 lines of `.cursor/HANDOFF.md` but now within 12 KB: the machine fields Mission Control reads (`Plan`, `Last updated`, `Mode`, `In progress`, `Next*`, `Backlog plans`, `Parked plans`, `Run queue`, `Queue cursor`, `Queue status`, with their indented sub-bullets) are always whole, prose bullets share the rest and end in a visible ` …[truncated N chars]` marker, and a closing line says how many were truncated. A HANDOFF that already fits is injected unchanged. On a 60-line HANDOFF with multi-thousand-character bullets the excerpt drops from about 61 KB (factory) or 38 KB (a consumer run) to under 12 KB, so every headless turn re-reads a smaller cached prefix.
- **Headless runs print status lines, not raw NDJSON.** `agent-kit run`, `run-plan` and `run-plan-all` on both backends (the `cursor-agent` tool events follow its published `tool_call` shape) now render the agent stream in the terminal as readable lines: assistant text, tool calls with a one-line argument summary, tool results (ok/error), hooks collapsed to one line, rate-limit warnings and the final result with status, cost and duration; thinking, init and catalog events stay silent. Non-TTY, `NO_COLOR` and `CI` print the same lines without color. The `.cursor/loop-logs/` file keeps the complete NDJSON, redaction unchanged.
- **Headless HITL transport decided (ADR `2026-09-19_headless-hitl-transport-and-live-tui.md`, Accepted).** `agent-kit run` / `run-plan` / `run-plan-all` on the `claude` backend will keep one `stream-json` child per run with stdin open and relay operator answers as `user` events; the numbered-list fallback gains a `HITL_GATE:` sentinel line and replies are stamped `HITL_REPLY:`. Point 7 of ADR `2026-08-27` is amended so the live Mission Control loop also covers the headless run lane (dependency lock unchanged). Decision only; the renderer, relay and TUI live mode ship in later phases.
- **Cursor native-audit keep-up (2026-09-16).** `docs/cursor-native-audit.md` and `docs/cursor-3-features.md` restamped for classified post-Projects surfaces (Custom modes, `/goal`, `/loop`, Origin, self-hosted machines, and related ignore rows). Projects ADR `2026-09-12` and Plan Mode ADR `2026-09-15` unchanged.
- **Kit plans stay SoT over host Plan Mode.** If Cursor already has a native plan, copy it into `.cursor/plans/` then run Gate A. Host Plan Mode does not replace Gate A/B. ADR `2026-09-15_kit-plans-sot-over-host-plan-mode.md`. Native-audit inventory and `.cursor/project-context.md` restamped to live **5.9.0** manifests (dated snapshot).
- **`/run-plan` L0 procedure is under 80 lines** (was 381). `/run-plan-all` and `/start-project` keep Goal, five hard stops, Ask labels, and a link to the skill. `hitl-ask-questions.mdc` stays the short always-applied rule.
- **Default-path HITL is one Ask at command entry.** Inbox, owed-close, and landing Asks are opt-in or post-default. Numbered-list fallback is path 1 (mandatory when Ask questions is missing). Ask questions matrix records a 2026-09-15 Grok 4.6 main-Agent re-probe (present); Auto and Sonnet were not re-probed this pass.
- **Session hard-rules Gate A** now matches `/start-project`: no-active-plan options include `Write plan and add to backlog` (`write / write+backlog / modify / cancel`).
- **Consumer L0 drops `/kit-staging` and `/kit-prod`.** Factory keeps the files. Native `/git-staging` / `/git-prod` stay git-only with one pointer bullet. `/start-project` critical path is Broad Intake + Gate A (product-context extract only when the payload mixes personal and product; autonomous scheduled mode is not intake). Mission Control TUI stays a third-surface viewer (ADR `2026-08-27_cli-native-mission-control-tui-thin-deps-third-surface.md`); no new CLI deps.
- **Agent Persona chrome runs after the command Ask.** Default chat chrome has no cockpit emoji. Personas stay chat tone only (`2026-07-26_agent-persona-vs-interface-skin.md` unchanged).
- **`/git-staging` stays on the routine after `gh` HTTP 401.** After a successful SSH push, auth failure prints the compare URL and waits. It does not invent dotenv, L0, CHANGELOG, or overlay-hash product. Troubleshooting no longer treats `gh auth login` as the first move in that case. ADR `2026-09-16_git-staging-stay-on-routine-no-invented-product.md`.
- **Consumer docs cover the headless TUI, `--plain`, `--no-hitl` and the HITL relay transport.** `docs/consumer-configuration.md`'s CLI table and `docs/getting-started.md` now document the Mission Control live view on `run` / `run-plan` / `run-plan-all`, the `--plain` and `--no-hitl` flags, and the sentinel-based relay (`HITL_GATE:` / `HITL_REPLY:`) that answers a gate from the terminal and resumes the same session, with the same-model stop conditions and the `git-prod` / `kit-prod` refusal restated. The `hitl-gates` skill gained a matching "interactive terminal" paragraph distinguishing this from the unattended-CI, one-tick-per-agent runner it already documented. `.cursor/commands/dashboard.md` step 4 now names the browser MCP per IDE lane and gets a Troubleshooting row for an extension error page while the server answers 200 (site-permission gap, not a dead server; do not retry navigate).
- **`/agent-kit-onboard` essential-deferral rule narrowed to match the code, and the code narrowed to match the intent.** An essential readiness check can be completed by an explicit deferral only when the scanner has zero recovery actions for it (e.g. `stack.detected` on an unrecognized language); an essential check with a listed action always resolves through that action. `agent-kit doctor` now prints `Deferred essential: <check-id> — <reason>` (and `deferredEssentials` in `--json`) whenever this path is used. ADR `decisions/2026-07-28_onboarding-completion-nonessential-deferral.md`, Amend 2026-09-20. `docs/repository-readiness-onboarding.md` documents which `doctor` flag writes which file (`--json` vs `--fix-safe` vs `--refresh-profile`), and `docs/consumer-configuration.md`'s "Repo profile" section corrects its blanket read-only claim for the three operator-confirmable subkeys.
- **`hitl-gates` skill split into one procedure page per command.** The 988-line, 104 KB `procedures.md` that `/run-plan`, `/run-plan-all`, `/continue-plan` and `/start-project` all shared is now four one-hop pages: `run-plan-tick-contract.md`, `start-project-intake.md`, `run-plan-all-queue.md`, and `/continue-plan`'s own 11-line resume procedure folded straight into `.cursor/commands/continue-plan.md` (it already restated most of the same steps). `procedures.md` stays as a short redirect so an existing consumer overlay copy lands somewhere useful on its next `agent-kit update`. `SKILL.md` gains `disable-model-invocation: true` (it listed nearly every command in its trigger description, which made it effectively always-on despite being nominally model-invoked; the sibling `core/qa/SKILL.md` already had this). Reading cost per command drops 48-87% (each command's own page plus `SKILL.md`, instead of the shared 104 KB file every command paid for); total on-disk bytes for the skill plus its four command stubs are flat-to-down versus before the split, not relocated the way #901 was (ADR `decisions/2026-09-20_contract-read-budget-and-laziness.md`).
- **Size pins on every consumer-L0 command, skill page, and generated `.claude` adapter.** New `packages/cli/src/docs/size-budgets.test.ts` pins bytes, lines, and longest line per class (150 lines / 8,192 B / 700 chars for a command; a matching table for skill pages and adapters), proven against a synthetic over-budget fixture so a regression fails CI the way `#901`'s silent regrowth did not. `plan-review-triage.md`, `plan-external-review.md`, `agent-kit-onboard.md`, `field-report-resolve.md`, `backlog-add.md`, and `dashboard-broadcast.md` moved their procedural detail into six new one-hop skill pages to fit; `dashboard.md`, `git-staging.md`, and `git-prod.md` needed a small rewrap. All 25 consumer-L0 commands now comply.
- **`cursor-plan-handoff.mdc` and `context-guardian.mdc` no longer restate the session hard rules and the `/run-plan` tick contract in full.** Both are `alwaysApply` rules loaded on every Cursor session alongside the SessionStart-injected hard rules; an audit found five near-verbatim paragraphs (manual-mode hard stop, `/start-project` gates, backlog CRUD, HANDOFF machine-field format, and the quota-stop recovery mechanics) each said twice. Folded to short pointers, keeping any sentence the other side didn't already say — no change of meaning, one line each rewrapped to fix a longest-line overage as a side effect. Combined `alwaysApply` rule bytes: 38,968 B -> 36,880 B.
- **HANDOFF growth contract: `agent-kit handoff --prune` and a `validate handoff` size warning.** `.cursor/HANDOFF.md` grows without bound because every tick appends a dated entry and nothing removes one. New limit: 200 lines, no line over 2,000 chars (bytes/lines/longest-line, never tokens; replaces `handoff.md`'s old "~500 tokens when possible" phrasing). `agent-kit handoff --prune [--keep N]` (default 5, explicit flag only, never automatic) keeps the N most recent narrative entries and archives the rest to `.cursor/context/archive/` (now gitignored, same class as HANDOFF.md itself), preserving every Mission-Control-parsed machine field byte-identical wherever it sits. `agent-kit validate handoff` warns when either limit is crossed. Proven live on this factory's own HANDOFF (108,272 B / 137 lines -> 52,818 B / 104 lines): a `dashboard-data.mjs` snapshot taken immediately before and after the prune has byte-identical `plans`, `runQueue`, and `checklistNotes`.
- **Docs closeout for the contract read budget work.** `docs/layers-spec.md` gains a "Read budgets and laziness" section naming which files are always-on, load on command, or load on glob, and the numeric budgets each class is pinned to. `docs/capability-inventory.md` records the delta. `docs/consumer-configuration.md`'s `agent-kit run-plan` table cell (was one 6,809-char line) is now a short cell plus a wrapped prose subsection underneath — same content, longest line 1,439 chars. `.cursor/memory/_index.md` (≈237 KiB) and `CHANGELOG.md` (≈286 KiB) are flagged, not fixed, as the same unbounded-growth symptom for a separate future plan.

### Fixed

- **`agent-kit validate plan` accepts the canonical plan template's indentation.** The frontmatter `- id:` check was column-0-only; `.cursor/context/templates/plan.md` indents `todos:` items by two spaces, so a plan written exactly by the template failed with `empty-todos`. The regex is now indent-tolerant, matching `plan-index`'s existing behavior.

## [5.9.0] - 2026-09-15

### Fixed

- **`npx install` / `update` no longer send you to a stale PATH `agent-kit`.** A global or pnpm shim at an older version (the binary that prints `agent-kit v5.7.0` after `npx @latest install`) used to be treated as "on PATH, run it directly". `init`/`update` from that binary then re-stamped the overlay. Install, init and update now compare PATH's `package.json` to this CLI, print the pinned `npx -y @dadado/agent-kit-cli@<this-version>` form, and on an interactive TTY with a writable npm prefix run `npm i -g` at that pin. `setup-global` no longer exits "nothing to fix" when the prefix is writable but PATH is missing or old. `status` names overlay/PATH drift and the same pin.
- **`agent-kit run-plan-all` is a terminal command.** Welcome and docs treated the queue as chat-only. `agent-kit run-plan-all`, `agent-kit run run-plan-all`, and `agent-kit /run-plan-all` dispatch `.cursor/commands/run-plan-all.md` (numbered-list HITL; not the `run-plan` tick loop). Typing `/run-plan-all` in zsh is a filesystem path. `/git-prod` and `/kit-prod` stay operator-gated.

## [5.8.0] - 2026-09-14

### Added

- **Pending-only plan index.** `agent-kit plan-index` (and sessionStart) writes `.cursor/context/plan-index.json` from HANDOFF-named plans. `/continue-plan`, `/run-plan-all`, and Broad Intake read index + HANDOFF; they do not glob `.cursor/plans/*.plan.md`.
- **Agent signature guard in `git-hooks/prepare-commit-msg`.** The hook was Cursor-only (it removed one `Co-authored-by: Cursor` trailer). It now strips any known coding-agent signature or session link from the commit message before it is recorded: Claude Code `Co-Authored-By: Claude ... <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/...` trailers, Cursor, Copilot, Codex, Gemini, Devin, Aider and peer co-author trailers, the `🤖 Generated with Claude Code` footer and `Made with Cursor` lines, and agent session URLs. Human `Co-authored-by:` trailers are kept (matching is on agent names, agent mail domains and session hosts, never on the trailer key). The pattern list is embedded in the hook (`--list`), so the documented single-file copy install stays self-contained, and a new `--check [file|-]` mode scans a message or PR body and exits 1 with the offending lines (the `/git-staging` and `/git-prod` routines run it as a hard stop, see the next bullet). POSIX sh, BSD and GNU grep. `node --test scripts/git-hooks-prepare-commit-msg.test.mjs` (in `pnpm test:root-node`). Scope, honestly: the hook strips on the machine where it is installed and does not rewrite history; the private factory branches already carry such trailers on past commits, while the public mirror's sync commits are written by `scripts/sync-public.mjs` with their own message and were found clean. Install: `git-hooks/README.md`.
- **Public repo is humans-only, technically now, not just by policy.** `git-hooks/pre-push` and `agent-kit guard shell` both refuse a direct write to the public mirror repo (`agent-kit-startup/agent-kit`, never this private repo) — `pre-push` blocks any push whose remote URL resolves there regardless of branch, and the shell guard's new `public-repo-direct-write` rule blocks `git push` (by URL, `-R`/`--repo`, or a named remote resolved via `git remote -v`) and `gh pr create` / `gh pr merge` naming that repo directly, same `ALLOW_PUBLIC_PUSH=1` escape shape as the existing `ALLOW_MAIN_PUSH` gate on both layers (independent of it — the public repo's `main` branch still needs both). `gh issue *` and `gh api` against the public repo are named, not-covered gaps (not silently enforced). Agents ship product changes to the public repo only through `scripts/sync-public.mjs` via CI, as before; this closes the "an agent shell could otherwise push/PR there directly" gap. Local guard only — it is not a substitute for GitHub branch protection or CODEOWNERS on the public repo itself, which stay an operator decision.
- **Agent signature gate in `/git-staging` and `/git-prod`** (`/kit-staging` and `/kit-prod` inherit it). Both routines now run `git-hooks/prepare-commit-msg --check` as a hard stop, in the same shape as the Evidence-checks merge gate: `/git-staging` scans the outgoing commit messages (`git log origin/staging..HEAD --format=%B`) before `git push` and the PR body (`gh pr view <N> --json body`) before `gh pr merge`; `/git-prod` scans the whole promotion delta (`git log origin/main..origin/staging --format=%B`) and, on the PR lane, the staging→main PR body before the merge to `main`. Exit 1 lists the offending lines and the routine stops until the message is reworded; exit 2 (missing hook) counts as red. This closes the "uninstalled hook" gap: a `Co-Authored-By: Claude ...` / `Claude-Session:` trailer, a `Generated with <agent>` line or an agent session URL that reached a branch commit (no hook, `--no-verify`, a commit made elsewhere) is caught before it can land on `staging` or `main`, where a squash merge would otherwise copy it into the branch history. Scope, honestly: the gate runs on the machine executing the routine; there is no server-side check on the private repo yet. SoT: `.cursor/commands/git-staging.md` step 5, `git-prod.md` step 5, `autogit/gitupdate.md` Prompt git staging §8–9 and Prompt git prod §5 and §7; `git-hooks/README.md`.
- **Install on a fresh Ubuntu 24.04 server** (`docs/install-ubuntu24-bare-metal.md`): a consumer recipe for a bare-metal or VM box with no Node.js and no terminal attached (cloud-init, Ansible, `bash -c` over SSH). NodeSource Node 20+ unattended, `git init` to clear the project-root guard without a prompt, `npm_config_cache=... npx -y @dadado/agent-kit-cli@latest install --yes` with a cache directory owned by the install, `status` to verify, and a recovery table for the `EPERM` cache-ownership and exit `255` signatures. Same CLI-first path as Getting Started, Port B stays the fallback, L0 only (no Ubuntu pack). Validated end-to-end on a clean Ubuntu 24.04 host on 2026-09-12: install, `status`, and the no-terminal (`bash -c ... </dev/null`) case all completed cleanly, no `EPERM` or exit `255`. Pointers from `install.md`, Getting Started and the docs index.
- **`agent-kit run <slash>`** starts one headless session whose prompt is the L0 command file under `.cursor/commands/`. `--backend auto` selects the first installed agent CLI (`cursor-agent`, then `claude`). Cursor Ask questions stays Cursor-only; headless confirmations are a numbered list. `/git-prod` is omitted from the catalog and is never auto-promoted. `agent-kit run-plan` stays the existing one-tick loop.
- **`--backend claude` for headless plan-loop ticks.** `agent-kit run-plan --backend claude` (and the `agent-kit run run-plan` alias) runs each tick as headless `claude -p` under the same one-tick contract as `cursor-agent`: one to-do per tick, `LOOP_TICK_RESULT` sentinel, `/git-staging` on a diff, never `/git-prod`. `--backend auto` no longer fails on a machine where only `claude` is installed. `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` pass through to the tick for gateway routing and are redacted in every tick log, tip and error on every backend, `cursor-agent` included (chunk-boundary safe; the gateway host and common encoded forms — JSON-escaped, URL-encoded, base64 at value start — are elided too, not only the exact value); `agent-kit run <slash>` on the `claude` backend gets the same env passthrough, log redaction and headless permission flags (`--dangerously-skip-permissions --permission-prompts none`), so a dispatched `git-staging` can actually commit. The claude child env drops the four nested-session markers the `claude` CLI itself strips (`CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_BRIDGE_SESSION_ID`). Pre-spawn checks: `claude >= 2.1.259` and the `.claude/commands/run-plan.md` adapter (`agent-kit install --claude`), each refused with a named cause. Opt-in caps `AGENT_KIT_CLAUDE_MAX_TURNS` / `AGENT_KIT_CLAUDE_MAX_BUDGET_USD` (no default). A tick whose stream-json result carries `is_error` stops the loop with the result subtype on the console. Console tips print workspace-relative paths and collapse the home directory to `~`. Reverses the `Not --backend claude plan-loop ticks` non-goal at every documented site under the reservation in ADR `2026-08-13_claude-cli-ultracode-orchestration-thin-adapter.md`; the audits reviewer key `externalPlanReview.backend: "claude"` is a different field and is untouched. MINOR.

### Changed

- **Cursor Projects (beta, shipped 2026-09-10) studied and decided: no structural change.** Primary-source study and ADR `2026-09-12_cursor-projects-thin-adapter.md` conclude Mission Kit's continuity model (HANDOFF/plans), plan-loop `BackendId` (`cursor-agent`/`claude` only), Mission Control's local-only/copy-only posture, and thin hook adapters all stay as-is — Projects is a Cursor-native surface the operator may use directly. `docs/cursor-3-features.md` (retitled from "Cursor 3.0 Features," same filename) gains a Projects row; `docs/cursor-native-audit.md` gains a Projects inventory row, a refreshed last-refreshed date, and records that `agent-kit cursor-awareness --check` does not detect Projects (no feature-keyword diff, only open action items and a version-number baseline).
- Mission Control TUI paints field labels with the muted visual-kit token and status / lifecycle values with dashboard `--green` / `--yellow` / `--red` / `--cyan`. `NO_COLOR`, `CI`, and non-TTY frames stay uncolored.

### Fixed

- **`agent-kit update` no longer silently overwrites a customized hook or script.** The consumer overlay that preserves edited kit files now covers `.cursor/hooks/` and `.cursor/scripts/` in addition to agents, skills and commands. A consumer that widened `.cursor/hooks/pre-commit/check-secrets.sh` (a security control) lost that edit to a no-version-change apply that printed only `+ path`; the file now stays as the consumer left it, is reported under `Preserved customized overlay` with its path, and the output says where the change belongs (`agent-kit diff`, `agent-kit contribute`, or a single-path `protected` pin). Unedited hooks and scripts still refresh, including copies shipped at v5.3.0–v5.7.0. The manifest `personalization.generatorVersion` is also restamped with the applying CLI version on every apply so it no longer disagrees with `version` after an update (the personalization result file itself is not regenerated).
- **`install` and `doctor` warn when the running CLI is behind npm `latest`**, honoring the existing `updateCheck` opt-in and interval (no network on every invoke by default). Recovery and post-install npx copy pin `@latest`. Mission Control TUI quit is exact `q` / `Q` / Ctrl-C, not a substring.
- Mission Control TUI live view: `q` quits, refresh no longer stacks collectors, a non-git cwd stays quiet, and the CLI pack gate pins `dashboard/lib` data deps (`semantic-model`, `terminal-snapshot`, `triage-heading`, `live-refresh`).
- **`agent-kit update` no longer reports success after an apply it could not deliver.** The apply path stamps `.cursor/agent-kit.json` with the version of the CLI executing it (`KIT_VERSION`), so an update run by a CLI older than the registry silently re-wrote the installed version and still printed `Update complete` — an operator chasing a new release would re-run `/update` indefinitely with no signal. The apply now compares the CLI against the registry checkout's version and refuses when it is behind, printing the pinned remedy (`npm i -g @dadado/agent-kit-cli@<version>`) and exiting 1. `--yes` does **not** lift the guard (non-interactive and hook paths are where a capped write hurts most); `--allow-stale-cli` is the factory/dev escape hatch. A registry checkout with no readable version warns and proceeds. A release can be mid-publish when the new content is already public but npm does not yet serve the matching version; the refusal says so and tells the operator to retry shortly rather than presenting an unfollowable `npm i -g`.
- **`update --check` names the binary upgrade** when the running CLI is itself behind the latest public tag. It previously said only `Run /update (Ask confirm) to apply`, which cannot reach the reported version from a stale CLI.
- **Apply output states the version actually written** (`v5.6.0 → v5.7.0`, or `unchanged at v5.7.0`), so a capped or no-op run is visible instead of reading identically to a successful bump.
- `/update` contract gains a required "upgrade the CLI binary first" step ahead of the apply, never applies through an unpinned `npx` (which can resolve a cached older build and reintroduce the same capping), and asks the operator to report the version transition.
- Consumer install and update copy-paste now uses `npx @dadado/agent-kit-cli@latest` so a stale npx cache cannot silently run an older CLI after a new publish. Pin `@x.y.z` when you need a reproducible install. The remaining `install --pack`, `install --claude` and `update --check` fences (`docs/bootstrap.md`, `docs/domain-packs.md`, `docs/getting-started.md`, `install.md`, `packages/cli/README.md`) now carry `@latest` too.

## [5.7.0] - 2026-08-27

### Changed

- Consumer install copy is Cursor-first: root `package.json`, README eyebrow, and getting-started no longer list VS Code or Windsurf as peer IDEs. Partial generators still ship; Action A7 (generator parity) stays a non-goal.
- Mission Kit landing shows the current public release version (New release pill plus a link to the public GitHub Release) and short product notes in the existing changelog field, matching the original pill-and-frame visual. Release version and product notes are static page fields, not a third-party feed or a factory-changelog dump. Operators stamp those two fields with `pnpm landing:update-release` (does not deploy).
- Consumer documentation rewritten with usage-first Fable copy. README hero section, getting-started guide, and CONTRIBUTING page now focus on concrete install steps, surfaces, and day-to-day workflow. Retired five-layer claim matrix from consumer storefront; factory evidence files preserved for CI.

### Added

- **Public changelog filter:** public GitHub `CHANGELOG.md`, GitHub Release notes, and the landing product-notes field publish only consumer and contributor product notes. Factory-only bullets stay behind `<!-- changelog-private -->` fences. Preview with `node scripts/public-changelog.mjs`; landing stamp uses `--version X.Y.Z --blurb` (never pass `CHANGELOG.md` as `--notes-file`).
- **`/kit-staging` and `/kit-prod`** wrap native `/git-staging` and `/git-prod` (those stay git-only: branch/MR for staging, `staging` → `main` plus tag and npm for prod). When a product changelog or release actually changed, the kit bundles add a surgical public-landing field update and, after an explicit Ask, deploy the landing to staging or promote it to production. `docs(memory)` monitor commits do not trigger a landing deploy. Repo-only shipping stays the native git commands.
- **CLI-native Mission Control TUI** (`agent-kit mission-control`): browser-free ASCII view of Mission, Flight Log, Checklist, and Crew Monitor. Reuses `dashboard/dashboard-data.mjs` / `semantic-model.mjs` without starting the HTTP server; live refresh uses the existing `PERIODIC_REFRESH_MS` poll. Visual-kit tokens (`HELMET_*` / `LABEL_MUTED`) and TTY / `NO_COLOR` / `CI` / `AGENT_KIT_REDUCED_MOTION` gates stay as in ADR `2026-08-13_cli-visual-kit-space-chrome.md`. ADR `2026-08-27_cli-native-mission-control-tui-thin-deps-third-surface.md` records stay-inside-thin-deps (`@clack/prompts` / `citty` / `kolorist` only; no Ink/ora/chalk/figlet) and that the TUI is a **third surface**, not a Path C replacement. Claude Code `/agent-kit` renders `mission-control --once` (one-shot; not a live loop). Plan `cli-native-mission-control-tui`.
- Mission Control **Git tab visual tree + new DevOps tab**. The Git tab's existing markdown `git log --graph` block stays as-is; a new state-colored vertical tree renders next to it, reusing the `.now-stepper`/`.now-step-marker` timeline primitive built for the Current Mission panel (parses `SNAPSHOT.git.graph`'s commit lines, flattened to one row per commit — HEAD/promoted-to-`origin/main`-or-`origin/staging` state-colored, degrading to a compact empty-state on an unparseable graph). New **DevOps** tab (`#devops`, nav dot, hash-deep-linkable) is scoped to CI/CD + deploy signal, distinct from the existing local-process-only Processes tab: a pipeline card from a new `dashboard-data.mjs` `gh run list` collector (budget-guarded, fails soft to an honest empty-state when `gh` is unavailable/unauthenticated or the run itself would blow the snapshot's soft time budget), and a best-effort "what shipped recently" deploy-activity card from `v*` git tags + the latest non-`Unreleased` `CHANGELOG.md` entry — deliberately not a live infra/hosting poll, and says so. `dashboardDataVersion` 1.3.0 -> 1.4.0. Plan `mc-git-tab-visual-tree-and-devops-panel`.
- **Per-agent/subagent context-usage cap**, docs + enforcement: ADR `2026-08-24_agent-context-usage-cap-window-pressure.md` sets a `<=50%`-of-window target using the existing `context_usage_percent` signal from the Cursor `preCompact` hook — the only real local window-pressure signal, reused exactly as-is (no new token/cost telemetry, no violation of the standing `2026-08-14_mc-idle-session-token-cost-no-go.md` no-go). Documents the operator's "190k tokens" framing as a window-size-class ratio (200K-class ~95%, 1M-class ~19% — hence the enforceable cap is a percentage, not a literal token count), and the coverage gap that `preCompact` is Cursor-only (no signal exists for Claude Code sessions today). `packages/cli/src/hooks/pre-compact.ts` gained `CONTEXT_USAGE_CAP_PERCENT = 50` and threshold logic in `buildPreCompactUserMessage`: a `preCompact` firing at/above the cap (or with no reported percentage — auto-compaction implies high pressure) escalates the emitted `user_message` to name the cap and force a HANDOFF checkpoint before continuing; below-cap firings keep the original gentle wording. `.cursor/commands/run-plan.md`'s tick-close contract gained step 3a treating an observed escalated firing as a mandatory (not optional) HANDOFF checkpoint. New `packages/cli/src/hooks/pre-compact.test.ts` (5 tests). Also surveyed 5 real third-party token-reduction/context-compression tools (Headroom, Caveman, Graphify, `atlassian-labs/mcp-compressor`, Tokalator) for scam/legitimacy risk — all rated `evaluate-further` (no confirmed malicious signal in any, but three show anomalous star-velocity worth independent scrutiny before reliance); none installed or adopted. Plan `agent-context-cap-and-token-tool-research`.

### Fixed

- DevOps tab pipeline card: `collectPipelineRuns()`'s `gh run list` timeout (`GH_RUN_LIST_TIMEOUT_MS`) had no real headroom over this repo's observed latency — 3500ms against live-measured samples spanning 2.1-9.9s across sessions (8 fresh samples this pass: 3476-6584ms, one 7674ms outlier). Fixed in dependency order: (1) the collector now runs **last** among the snapshot's budget-guarded collectors (after processes, detached-audit-sessions, agentPrompts, externalReports, subagentRuns), not ahead of them, so a slow `gh` network call can no longer starve the local-only collectors sharing `SNAPSHOT_BUDGET_MS`; call cost trimmed too (`--limit` 10 -> 5, unused `databaseId`/`url` `--json` fields dropped — neither is read by the card). (2) `GH_RUN_LIST_TIMEOUT_MS` raised 3500ms -> 12000ms with real margin over the measured range; `SNAPSHOT_BUDGET_MS` default raised by the same delta (12000ms -> 20500ms) so the larger reserve the collector needs is actually available. (3) The pipeline card's empty-state copy no longer unconditionally blames "gh is unavailable or not authenticated" — the collector now returns a `reason` (`"budget"` when the shared snapshot budget ran out before `gh` was even attempted, `"call-failed"` when `gh` was attempted and failed/timed out) and the card copy follows it. Live 5-run + 1-diagnostic-budget verification (this sandboxed dev environment) found the dominant real failure mode is in fact `"budget"`: a separate, out-of-scope collector (`SNAPSHOT.git`, ~10 unguarded `execSync` calls with no budget check) is consuming the entire default budget on its own here, before the snapshot even reaches the now-last-placed pipeline collector — confirmed via a diagnostic run with `AGENT_KIT_DASHBOARD_DATA_BUDGET_MS=60000`, which returns `available: true` with real runs. That collector is unguarded/unbudgeted and outside this fix's scope; noted as a residual. Plan `close-mc-git-tab-devops-pipeline-timeout-residuals`.

## [5.6.0] - 2026-08-24

### Added

- `registry/registry.json`'s L0 section is now **generated from code** (`packages/cli/src/lifecycle/l0.ts`'s `L0_ARTIFACTS`) on every `scripts/build-registry.mjs` run, instead of hand-curated — reviving the abandoned `archive/l0-generate-from-code` tag against the current pipeline. New `scripts/derive-l0-artifacts.ts` + `scripts/emit-l0-artifacts.mjs` (via `pnpm --filter @dadado/agent-kit-cli exec tsx`, since `tsx` isn't hoisted to the repo root). Verified idempotent (two consecutive rebuilds produce zero diff) and non-regressive on hand-curated L2 entries (`readCuratedArtifacts` narrowed to `layer === "L2"` only — L0 no longer needs preserving-by-hand). Closed two real drift gaps surfaced along the way: `dashboard-broadcast`/`update` commands added to `L0_ARTIFACTS` (existed on disk, were never declared), and `install.md`'s Port B table reconciled to match. `l0.test.ts` deliberately keeps its portable "legacy `onboard` absent" assert rather than a strict `registryL0Paths === canonicalSources` equality — private-repo parity is already enforced by CI's repo-gated "Registry catalog parity" step, and the public mirror independently owns `registry/**`, so a second unconditional test-level assert would reintroduce the public-CI break `errors/2026-07-24_public-sync-ci-test-portability.md` already paid down twice. Plan `l0-generate-from-code-revival`.
- Public storefront README gets the visual identity it never had: a shields badge row (npm version, PolyForm NC license, Node >=20, public Release Latest — no CI badge, the public mirror pipeline skips factory tests), a helmet hero (`dashboard/logo.svg`, visual-kit palette) plus the CLI's 9-line `HELMET_ASCII` as a monochrome fenced block, a curated 2×2 Mission Control screenshot gallery (`assets/production/*.png`, newly synced), and a GitHub social preview asset (`dashboard/social-preview.svg`/`.png`, 1280×640, helmet on the `#0b0e14` plate per the marketplace logo spec) with an apply checklist in `docs/github-about.md`. `packages/cli/README.md` (the actual npm storefront) gets minimal badge/hero parity. Plan `readme-public-hero-badges`.

### Fixed

- Audits `monitor_wants_advisor()` (`.cursor/scripts/plan-external-review.sh:1734`) used an unanchored `grep -qF` substring match on the `<!-- audits-advisor-escalate -->` sentinel, so any prose *mention* of it — including a negation like "no `<!-- audits-advisor-escalate -->` needed" — false-positived and re-spawned a costly Opus advisor pass on every future audit run touching that monitor. Now anchored to a standalone HTML-comment line (`grep -qE '^[[:space:]]*<!-- audits-advisor-escalate -->[[:space:]]*$'`), matching the prompt template's own "exactly one HTML comment line" contract. Verified against both known false positives (`plan-monitor-audits-atomic-wait-reviewer-fallback.md`, `plan-monitor-deepseek-harness-modernization-study.md:79`), which no longer match; a genuine standalone sentinel line still triggers escalation. Regression test added (`plan-external-review-model-routing.test.mjs`). Found by an Opus advisor pass during the 2026-08-22 `deepseek-harness-modernization-study` audit; done-marker suppression (Phase 2) considered and skipped as unsafe — see plan body. Plan `audits-advisor-escalate-sentinel-anchor-fix`.
- `check-public-deny-links.mjs` failed closed only on an explicit manifest `!exclude`; a README/docs link into a path the manifest never mentions at all (neither included nor excluded) passed silently and 404'd on the public mirror. Now checks `isPublicSyncedPath` directly, so "absent from the manifest" fails too. Also fixes two by-products of the stricter check rather than suppressing them: template `{placeholder}` interpolations (`isPlaceholderTarget`, matching the existing `check-markdown-links.mjs` convention) and a real folder link in a `.mdc` rule file whose trailing-slash target needs restoring before it matches the `git-hooks/**` glob. Broad Intake 2026-08-16 error finding, plan `readme-public-hero-badges`.
- `sync-public.mjs`'s content-denylist scan read every synced file via `readFileSync(path, "utf8")` and relied on a try/catch to skip binaries — but that read never throws on binary bytes in Node, so the intended binary exemption never actually applied. Latent since the manifest never included a binary file before; surfaced as a false positive (a private-client-name denylist term coincidentally present in a screenshot's compressed PNG bytes) the moment `assets/production/*.png` was added. Fixed with a real binary check (NUL byte in the first 8000 bytes, the same heuristic `git`/`grep -I` use) ahead of the UTF-8 decode + regex scan.

## [5.5.0] - 2026-08-22

### Added

- Kit-repo **domain skill** `.cursor/skills/domain/llm-security-ops/` (SKILL.md + `owasp-llm-map.md`, `local-lab-ops.md`, `mitigation-patterns.md`): OWASP Top 10 for LLM Applications 2025 detect/mitigate/review checklists plus local LLM lab ops (Docker Compose + Ollama), distilled from the external [Urutau-LLM-Lab](https://github.com/thamaraprata/Urutau-LLM-Lab/) curriculum. **Project-owned and one-way**: not a registry member, not a pack member, no L0 command, not consumer-installable — it layers on the `security-reviewer` agent and `cybersec` pack without replacing classic AppSec checklists. Educational/defensive only (no exploit payloads or flags in-tree); the lab itself stays external and unvendored. ADR `2026-08-17_urutau-llm-lab-external-curriculum-domain-skill.md`; first member of the `.cursor/skills/domain/` scaffold (ADR 2026-08-02).
- Consumer install docs name `--force-root` and the start-from-zero path for the first time: `docs/getting-started.md` gains **Project root guard** (which shapes are refused, warn-vs-refuse by interactivity) and **Starting from an empty folder** (`git init` recommended, `--force-root`, or the interactive `Proceed anyway?` yes). `install.md` mirrors both. Installing without Git stays supported - `/agent-kit-onboard` still owns the Git pillar and the CLI never runs `git init` for you.
- Audit wait-state **garbage collection**: liveness of `.cursor/context/audit-wait/<slug>.json` is `deadline` vs wall clock, not `status: "armed"`. Any arm or poll expires that slug's own dead file on contact (`status` -> `timeout`, `remainingBudgetSeconds` -> `0`, with `armEpoch`, `deadline`, `backend`, `implementerModel`, `reviewerModel`, and any `cloudAgentId` / `cloudRunId` preserved), so a stale arm is never resumed as live leftover budget. New opt-in sweep `--gc-wait-state` (or `AGENT_KIT_AUDIT_GC_WAIT_STATE=1`) walks every wait-state file, expires each dead armed one, skips live and already-terminal files with one line per decision, and with no plan argument sweeps and exits `0` without starting an audit; `--dry-run` previews. No new status outside the ADR enum (`armed` | `ready` | `timeout` | `soft-fail`). Tests `.cursor/scripts/plan-external-review-atomic-wait.test.mjs`.
- Field Report **owed** can now close honestly in the Claude CLI lane. When a slug's wait-state is terminal-and-dead (`status: "timeout"`/`"soft-fail"`, or `"armed"` past `deadline`) **and** a genuine post-hoc `plan-monitor-<slug>.md` exists on disk, `/run-plan` and `/run-plan-all` offer an owed-close HITL: `Adopt existing monitor` (routes into `/plan-review-triage <path>`; the durable triage heading records **reviewed-by-adoption**) or `Ack owed without review` (closes as **acked**, recorded unreviewed). The earlier exit `3` stays `3`, the wait-state `status` is never rewritten to `ready`, and a duplicate re-arm against already-merged work is no longer the only sanctioned route. `Not now` leaves the row owed.
- Audits pre-flight (`externalPlanReview.preflight`) also refuses or warns on **unsatisfiable config**: `enabled: true` with `backend` pinned `"claude"` in the Claude CLI lane can only end owed (audits are a non-goal there, and a pinned Claude reviewer against a Claude implementer is an honest same-model skip), and `midBatchAudits: true` multiplies it across a queue. `warn` surfaces the combination once with the outs (`backend: "auto"`, `"cursor"`, `"cloud"`); `block` does not start the run or the queue. `/run-plan-all` checks before the confirm Ask. A growing owed pile is no longer the only signal.
- Audit sessions gain a **host-global ceiling, a bounded lifetime, and a visibility surface** alongside the per-workspace cap. The 2026-08-14 incident piled 26 detached `agent-kit-audit-*` sessions across four workspace tokens (13/10/2/1) on one 16 GB host while every token stayed under `AGENT_KIT_AUDIT_SESSION_CAP=20` — the cap is per token, the exhausted resource is the host. **Ceiling:** the launcher now also counts detached sessions across the **whole** `agent-kit-audit-` namespace (foreign tokens and legacy unscoped names included) and refuses to spawn at `AGENT_KIT_AUDIT_SESSION_HOST_CAP` (default 24: at or above the per-token cap so it cannot shadow it, below the observed 26-session collapse; `0` disables). The refusal reuses the existing soft-fail shape (no new exit codes) and prints a per-token breakdown stating that the workspace-scoped dispose command only reaps this workspace's share. Attribution is unchanged: reap and dispose stay owned-token-only, and the `--dry-run` `audit-sessions:` owned line is byte-identical, with a new `audit-sessions-host:` line beside it. **Lifetime:** the detached tmux/screen spawn is now self-terminating at spawn — wrapped with `timeout`/`gtimeout` when available, else a watchdog subshell signaling only the session's own process group — after `AGENT_KIT_AUDIT_SESSION_MAX_AGE` seconds (default 3600; `0` disables), so a forgotten session never depends on a later launcher run to die (the opt-in `AGENT_KIT_AUDIT_REAP` sweep stays a separate mechanism). Attached and foreign-token sessions are never killed; emulator/Terminal channels stay advisory; the 60s progress gate remains a launch honesty check, not a lifetime. **Visibility:** the sessionStart hook emits one fail-open section with the host-wide detached count and oldest age (only when count >= 1; silent on zero/missing tool/error, 2s timeouts), and Mission Control exposes `system.detachedAuditSessions` (`{count, oldestAgeSeconds}`|null) with a conditional note in the Processes section. Dogfood `cursor_audit_session_cap_host_scope_2026_08_14.md`; ADR `2026-07-30_audits-pty-progress-gate-zombie-policy.md` amended 2026-08-17.
- `guard prompt` detects **hyphenated vendor `sk-` keys** (`sk-ant-api03-…`, `sk-proj-…`) via a new `sk-hyphenated-vendor` pattern. `openai-sk` is `/\bsk-[A-Za-z0-9]{20,}\b/` and its body class excludes `-`, so those keys returned `hits: []` — indistinguishable from a clean prompt, with the fail-open prompt hook as the only net. `maskSecretExcerpt` learned the hyphen in the same change, so the new detection cannot put raw key material into `SecretHit.excerpt`. Fail-open posture is unchanged. Memory `errors/2026-08-14_guard-secrets-scope-vs-claims.md`.
- **Claude Code consumer adapters**, opt-in via `install --claude` (default install output unchanged without the flag): `.claude/commands/<name>.md` thin pointer adapters for every installed `.cursor/commands/*.md` (no command prose copied, overlay-tracked so hand edits survive a re-run), and a SessionStart hook merged idempotently into `.claude/settings.json` so the same session context Cursor gets from `sessionStart` now auto-loads in Claude Code too. `agent-kit hook session-start` gained `--format claude` (plain stdout, live-docs-verified as the shape Claude Code's SessionStart hooks actually consume — no JSON wrapper, no `node -e` unwrapper needed in consumer settings); `--format cursor` stays the byte-identical default. An existing `.claude/settings.json` that fails to parse is never touched — `install` prints the hook entry to paste in by hand instead. ADR `2026-08-13_claude-cli-kit-load-bootstrap.md` amended 2026-08-21 (reverses its own discarded SessionStart-hook alternative; the mechanism was always sanctioned by `2026-07-29_cli-invariants-thin-hook-adapters.md`, only the Claude Code surface was closed). Dogfood `cursor_claude_code_consumer_adapters_prototype_2026_08_16.md`.
- `agent-kit doctor` reports an environment pillar (bin-on-PATH, npm global prefix writability, Node version, shell profile) via a new `env` field in `--json` output (`env.binOnPath`, `env.npmPrefixWritable` + `env.npmPrefix` detail, `env.nodeVersionOk` + `env.nodeVersion`, `env.shellProfile` + `env.shell`) and a human "environment:" summary section. Read-only diagnostics, no writes.
- `agent-kit setup-global`: self-heals a root-owned npm global prefix (relocates to `~/.npm-global`, fixes `PATH` via the detected shell profile with an idempotent marker comment, reinstalls globally, then verifies), with per-step confirmation, `--dry-run`, and a safe non-interactive fallback (prints manual copy-paste steps, mutates nothing). Never `sudo`/`chown`. Invoke via `npx @dadado/agent-kit-cli setup-global` (works before a global install) or bare `agent-kit setup-global` after one.

### Changed

- `install`/`init`'s post-install "what now" line is now environment-aware: `printInstallEpilogue()` prints a 3-option guided block (keep using npx / run `setup-global` / manual steps) when a bare `agent-kit` isn't on `PATH` yet, instead of the old static npx-ephemeral hint. When the bin is already on `PATH`, it prints one short positive line instead.
- `classifyInstallError` (`packages/cli/src/utils/terminal.ts`) distinguishes a root-owned npm global-prefix `EACCES` (new `npm-global-eacces` kind) from the generic `eperm` kind, pointing recovery at `npx @dadado/agent-kit-cli setup-global` plus the manual one-liner instead of the generic npm-cache-ownership hint.

### Fixed

- `validateProjectRoot` no longer treats any directory with `.git` as a project root. A root that has `.git` **and** two or more immediate child directories that are themselves repositories is a parent-of-repos: refused in non-interactive mode, warned with a default-no `Proceed anyway?` prompt interactively. Previously `npx @dadado/agent-kit-cli install` one level above the intended project wrote L0 into the wrong grain, silently under `--yes`/CI. The scan is one level deep, skips dot-directories and `node_modules`, stops at the threshold, and is capped at 200 entries. Threshold is 2 because a single nested repo is the normal vendored/submodule shape; a child-directory count alone would false-positive on monorepos. A root that already has `.cursor/agent-kit.json` is never re-flagged. `--force-root` still bypasses, and `update` gets the same behaviour.
- `agent-kit init` runs the project-root guard. It is a compat wrapper over `performInstall`, which writes L0, but it never called `confirmProjectRoot` - so `init` in a blank no-git folder or a parent-of-repos root wrote the tree with no confirmation, bypassing the guard entirely. It now confirms the same way `install` does and accepts `--yes` / `--force-root`.
- Root refusals print what to do instead. Validation returns a `recovery` block next to the short `reason`, and `install` / `update` / `init` print it on a hard refusal: `git init` here (recommended), `--force-root`, or yes at the interactive prompt. The empty-folder refusal used to name only `--force-root`, which no consumer doc mentioned.
- Post-install copy stops implying a bare `agent-kit` is on `PATH`. `npx @dadado/agent-kit-cli install` is ephemeral and never links `bin.agent-kit`, so `docs/getting-started.md` now leads with the two honest invocation forms (`npx @dadado/agent-kit-cli <subcommand>`, or `npm i -g @dadado/agent-kit-cli` then bare `agent-kit`) and its command table lists subcommands rather than a PATH binary; `install.md` and the README Mission Control fences follow. `install` and `init` share one `nextStepAfterInstall` / `ONGOING_CLI_INVOCATION` pair, pinned by tests. `npx` stays ephemeral - only the copy changed.
- Guard and secrets prose no longer advertises coverage the invariants do not cast. `guard shell --help` and the `shell-guard.ts` header call it a **git-workflow / protected-branch** deny-list instead of "the destructive deny-list": `SHELL_DENY_RULES` is five git-scoped rules and `rm -rf /`, `chmod -R 777 /`, `dd …` are allowed by design (ADR `2026-07-29_cli-invariants-thin-hook-adapters.md`) — the claim was renamed, no rule was added and `ALLOW_MAIN_PUSH` is untouched. `SECRET_PATTERNS` states its relation to pre-commit `check-secrets` as **one-way** (the prompt scan is a strict superset; the hook greps the single `json-secret-kv` expression under `*.json|*.js|*.ts|*.env`, so `.md` / `.yaml` / `.sh` / dotfiles are scanned by neither lane) instead of claiming alignment. Each sentence is now pinned by a test against the rule set, the pattern ids, and the hook file, so prose cannot drift.

## [5.4.0] - 2026-08-15

### Changed

- CI no longer runs the entire build twice per pull-request push. `push: branches ["**"]` overlapped `pull_request` completely; pushes now trigger on `main`, `staging` and `v*` tags, where there is no PR to cover them. Superseded **PR** runs are cancelled by a concurrency group; `main`, `staging` and tag runs always finish. Both properties are pinned by tests.
- CI builds before its guard steps. `test:root-node` includes the session-start hook diagnostic, which asserts the hook resolves the CLI through `packages/cli/dist` instead of reporting degraded mode; with `Build` ordered last, that suite could only pass on a machine that had already built. A pin test now holds the order.
- Ten root test suites that no command ran are now in `test:root-node`, which CI executes: the plan-external-review atomic-wait / backend-cascade / model-routing suites, `comms-draft`, `check-guidance-stale-claims`, `validate-memory-index`, `hook-session-start-diagnostic`, `orchestration-defects-regression`, `sync-landing` and `sync-public-guards`. 46 root tests become 87. The two guards that had tests but no runner - `check:guidance-claims` and `check:memory-index` - are npm scripts now and run inside CI's Evidence checks.
- `docs/DEVELOPMENT.md` gains a repository-layout table for the root artifacts that read as leftovers but are not: `cursor-handoff`, the install contracts, the registry authoring docs, `skills-registry.json`, `HANDOFF.md.example`, `autogit/`, `_legacy/`, `dogfood/`. Each is path-stable for a reason (public-sync manifest entries, raw-URL install links, inbound references), which is why they stay at the root.
- `dashboard/README.md` documents the Mission Control runtime layout and, explicitly, why its tests live in `packages/cli/src/dashboard/` - the CLI package owns the workspace's only test runner and imports the `.mjs` files directly, so there is one implementation under test rather than a copy.
- `docs/evidence/README.md` states, per artifact, which generator produces it, whether it reproduces off the generating machine, and whether CI enforces it. `evidence:file-ledger:check` is documented as a local replay tool rather than a gate - its census covers the working tree, stashes and ignored-operational files, so it cannot pass on another checkout - and its failure message now says so instead of reading like a stale artifact.
- New `check:markdown-links` guard (`scripts/check-markdown-links.mjs`, wired into `test:root-node`, so CI's Evidence checks enforce it): every relative markdown link in the tracked surface must resolve, with template placeholders (`{plan-slug}`) explicitly excluded. 234 files scanned.
- `pnpm lint` now covers the half of the repository Biome never saw: `dashboard/**`, `scripts/**` and `.cursor/scripts/**` are checked before `turbo run lint` fans out to the workspace packages. Previously the only `lint` task in the graph was `packages/cli`'s `biome check src`, so 56 root-level files - including the Mission Control runtime and the evidence generators - were exempt from the same gate that CI and `/git-staging` present as repo-wide.

### Fixed

- `landing:vendor` reports the real failure. The React/ReactDOM download had no status check and no timeout, so a CDN 404 or 500 was hashed as if it were the library and surfaced as a confusing "SRI mismatch"; a hung connection had no bound at all. It now fails with the HTTP status and aborts after 30s.
- `sync-public` no longer shells out to `sleep(1)` between poll attempts - a POSIX-only dependency in the publication path. The synchronous wait uses `Atomics.wait` on a zeroed buffer instead.
- De-flake the dashboard auth-exemption test. Its readiness loop slept only when `fetch` threw, so a non-ready status spun the event loop the spawned `serve.mjs` needed to finish booting, and an accepted-but-unanswered connection could consume the entire budget because no attempt was bounded. Each attempt now carries a 2s `AbortSignal.timeout`, every iteration is spaced, an early child exit fails immediately with its stderr instead of waiting for the test timeout, and the budget is 20s inside a 60s test.
- `agent-kit contribute` carries a skill's companion files upstream. `buildRegistryPathMap` mapped only `SKILL.md`, and the path guess accepted only paths ending in `/SKILL.md`, so a consumer that added a checklist or a `references/` file to a skill contributed the entry point and silently dropped the rest. Both now treat a skill as the directory it is; the legacy flat layout still maps to `community`.
- Skill companion files reach the consumer. `agent-kit add`, pack install, L0 sync and `agent-kit diff` enumerated `SKILL.md` and nothing else, so a skill that ships a checklist or a `references/` folder arrived with dead links in every installed tree. Install and diff now share one `skillFileTargets()` enumerator (recursive, `SKILL.md` first, hidden files skipped, and a missing directory still yields the old single pair), so the whole skill lands.
- Derived guidance no longer pins a superseded release. `.cursor/project-context.md` recorded product version 5.2.1 and lane SHAs frozen at 2026-07-31 while the tree shipped 5.3.0; comms surfaces (`docs/comms*.md`, the `mission-kit-comms` skill and agent), `docs/cursor-update-awareness.md` and `install.md` restated 5.0.0 / 5.2.x as the current release. Where the number was load-bearing it is now dated and paired with the surface to read it from (`CHANGELOG.md`, npm `dist-tags`, `.cursor-plugin/plugin.json`); `docs/npm-publish-checklist.md` drops its 5.0.0-era "today" snapshots for the commands that answer the question at run time.
- Dead relative links across the tracked markdown surface: `.cursor/agents/**` pointed at `.cursor/rules/*.mdc`, `autogit/gitupdate.md` and `README.md` as if it were reading from the repository root, `docs/capability-inventory.md` prefixed its own siblings with `docs/`, and `autogit/plan-routine.md` did the same. References to private trees (`.cursor/memory/**`) are now inline paths rather than links, since those paths never reach the public sync. `.cursor/skills/community/n8n-workflows/` regained the `checklist-n8n.md` its `SKILL.md` links to.
- Clear the 16 Biome violations that scope gap had been hiding: formatting in `dashboard/lib/triage-heading.mjs`, `scripts/validate-memory-index*.mjs`, `scripts/git-hooks-pre-commit-composed.test.mjs`, `.cursor/scripts/comms-draft.mjs` and `.cursor/scripts/plan-external-review-progress-gate.test.mjs`; `resolveSnapshotRepoRoot` no longer declares a defaulted parameter before a required one (the `undefined` env still falls back to `process.env`, matching `guards.d.mts`); `indexLinkTargets` uses `matchAll` instead of an assignment-in-condition loop; the session-start hook diagnostic builds its env by destructuring instead of `delete`.

## [5.3.0] - 2026-08-15

### Added

- Optional **Cursor Cloud Agents audits backend**: `externalPlanReview.backend: "cloud"` runs the post-hoc plan review on Cursor Cloud Agents over REST (`https://api.cursor.com`) and writes the same `plan-monitor-*.md` findings contract. It is a **pin only** — `"auto"` still cascades Claude → Cursor Agent CLI and never reaches it. Because Cloud Agents clone the repo, it reviews the **pushed** branch and a preflight soft-fails on unpushed `HEAD` instead of auditing state the reviewer cannot see (`backend: "cursor"` remains the working-tree reviewer). The launcher writes the monitor from the terminal run result, so freshness, exits `0|3|4`, `autoRemediate: false`, implementer≠reviewer, and `/plan-review-triage` are unchanged; `autoCreatePR` and `workOnCurrentBranch` are hard-off and not configurable. `ERROR` / `CANCELLED` / `EXPIRED` / empty results write no monitor and fabricate nothing; agent and run ids persist in wait-state for exit-3 resume. `--batch` is refused rather than partially covered. New config: `externalPlanReview.cloudAgent` (`repoUrl`, `startingRef`, `model`). Requires `curl`, `node`, and `CURSOR_API_KEY` — no new runtime dependency, and `@cursor/sdk` is deliberately **not** vendored (it needs Node 22.13+ against the kit's `engines >=20`). ADR `2026-08-14_cursor-cloud-agents-sdk-audits-backend.md`; tests `.cursor/scripts/plan-external-review-cloud-backend.test.mjs`.
- Spec Kit SDD research: Accepted ADR maps GitHub Spec Kit commands onto existing Agent Kit surfaces (adapt vocabulary, ignore runtime / CLI / `.specify/`). Getting-started pointer and plan-template Goal what/why cue. ADR `2026-08-14_spec-kit-sdd-adapt-ignore.md`.
- **Multi-instance Mission Control broadcast**: `agent-kit dashboard-broadcast` / `npm run dashboard:broadcast` binds the same per-workspace port allocation as `/dashboard` (hash of the snapshot root in `3333-3588`) instead of a hardcoded `3333`, so a broadcast starts **beside** an already-running instance. New `classifyBroadcastListener` / `resolveBroadcastPort` / `describeBroadcastListener` in `dashboard/lib/guards.mjs` walk the candidate ports and reuse **only** this workspace's own broadcast — reuse requires LAN reachability, not just a matching `system.repoRoot`, because a loopback panel answers `?token=` with 200 without any token. Everything else (our loopback panel, another workspace, a token-gated instance this token cannot identify, an unknown process) is skipped and left running. Export a stable `MISSION_CONTROL_TOKEN` to reuse an existing broadcast instead of starting another. The broadcast log is now per workspace (`/tmp/mission-control-broadcast-<rootId>.log`).

### Fixed

- HANDOFF HITL claims (parked, approved, deferred, confirmed, stopped-by-operator) must record Ask id, operator reply, or `agent-inferred`. A refused command is terminal in the worker contract (same class as never `/git-prod`). Queue and audit start preflight the detached `agent-kit-audit-*` session pile (warn or offer reap; cap surfaces in the orchestrator Ask, not only launcher stderr).
- `/backlog-add` (and the reused Broad Intake worker) never Asks on non-essential `confirm-provider` / `collaboration.provider`. One-line advisory or silence, then Broad Intake → write Ask.
- Audit wait-slice exit 3 with leftover `waitTimeoutSeconds` resumes in the same `/run-plan` / `/run-plan-all` session (re-arm `--wait-monitor`) before advancing the queue or skipping triage. Exit 3 is still timeout-only and is never narrated as reviewed.
- Broadcast preflight no longer answers a busy port with `kill "$(lsof -nP -iTCP:3333 -sTCP:LISTEN -t)"`. It names who holds each port it walked past (this workspace's loopback panel, another workspace by root, a token-gated instance, an unidentified process), leaves them running, and offers a `kill` line **only** for a listener proven to be this workspace's own. Explicit `PORT` still refuses rather than silently moving. The starter also stamps `PORT` and `MISSION_CONTROL_REPO_ROOT` onto the detached `serve.mjs` env on both spawn paths, so the server binds the allocated port instead of falling back to `3333`. The token gate for non-loopback bind is unchanged.

### Changed

- Operator submitted the Core Pack plugin to Cursor Marketplace (pending review).
- Daily dogfood and audit path stays on `/run-plan`, `/run-plan-all`, `/continue-plan`, and `/backlog-add`. When Unprocessed is non-empty, those commands may Ask `Analyze inbox now` / `Enqueue Fix now` / `Not now` (never auto-analyze). `/dogfood` stays file-only. Notes become plans/memory after HITL, never `plan-monitor-*.md`. When audits are enabled, arm/wait/rearm/triage continuation is the `/run-plan` / `/run-plan-all` default; `/plan-external-review` and `/plan-review-triage` stay specialist SoT. ADR `2026-08-14_main-command-dogfood-audit-routing.md`.

## [5.2.1] - 2026-08-14

### Changed

- Marketplace SoT no longer claims the public plugin manifest is **4.8.9** / metadata-only. Public `.cursor-plugin/plugin.json` is **5.2.0** with explicit component paths; live Cursor Marketplace submission stays publisher HITL and unchecked (`docs/marketplace.md`, `docs/cursor-update-awareness.md`, `docs/comms-channel-map.md`, `docs/cursor-native-audit.md`).
- Marketplace / plugin logotype is `dashboard/logo-marketplace.svg`: 512×512 (1:1) SVG, transparent square canvas, rounded `#0b0e14` plate, Cursor-skin stroke mark centered. Mission Control chrome still uses unplated `dashboard/logo.svg` (legacy) and `dashboard/logo-cursor.svg` (Cursor skin).
- Production also versions the Mission Control logo marks (helmet, cursor-skin, marketplace plate) under `assets/production/` (private; not public-synced).

### Fixed

- `/plan-review-triage` no longer tells agents to suggest Field Report **Review all** or `/field-report-review` when every monitor is already triaged. Next step is `/plan-external-review` if a new review is owed, or a Flight Log **Copy triage command** paste. There is no `/field-report-review` slash command and no Mission Control **Review all** button.

## [5.2.0] - 2026-08-14

### Added

- Factory CI Evidence checks run the root `node --test` suites (`plan-external-review-progress-gate.test.mjs`, `check-public-deny-links.test.mjs`, `verify-cli-dashboard-pack.test.mjs`, `git-hooks-pre-commit-composed.test.mjs`) via `pnpm test:root-node`. Scan scripts themselves already ran in CI.
- Dashboard `guards.d.mts` now declares every `export function` and `export const` from `dashboard/lib/guards.mjs` (49/49), pinned by `packages/cli/src/dashboard/guards-dts-parity.test.ts`.
- Overlay known-hashes refresh helper: `pnpm overlay:hashes` (root) / `npm run overlay:hashes` (`packages/cli`, `src/lifecycle/refresh-known-hashes.ts`) appends missing consumer-overlay content hashes to `KNOWN_SHIPPED_OVERLAY_HASHES` after L0 command/agent/skill body edits, enumerating the same sources as the overlay coverage tests (L0 overlay artifacts + registry skills core/community). Append-only (existing entries and inline comments are never removed or reordered), idempotent, with `overlay:hashes:check` exiting non-zero listing missing hashes without writing; replaces the manual hand-append step previously documented in `docs/marketplace.md`.
- Knowledge-classification dirty-tree guard: the generator warns on in-scope working-tree drift and refuses regeneration with `--require-clean-tree` (now default in `pnpm evidence:knowledge-classification`) when tracked in-scope paths carry unstaged edits, closing the regen-poison class behind three stale-ledger incidents (ADR `2026-08-13_ledger-regen-clean-tree-guard.md`).

### Changed

- `/plan-review-triage` Step 2b names `.cursor/plans/`, `.cursor/plans/archive/`, and HANDOFF Backlog as `closeout_depth` sources; Hard stop 5 points at the depth-capped override (Ask Other) instead of a dead-end Write residuals redirect.
- R15 Closed-by append on `plan-monitor-harden-cursor-awareness-inventory-cwd.md` for R2–R4 (factory composed pre-commit, `inventoryRoot` JSON, stamp at resolved root).
- R15 Closed-by appends on the owning monitors for live Relevant skills rows, root `node --test` CI wiring, landing SoR ADR supersession, and triage-guidelines caveat (`personalization-context-and-ci-root-tests`).
- Landing SoR ADR `2026-08-05_landing-external-design-source-of-record` records a dated supersession: rollback is not a self-contained single-file zip; live procedure is `docs/agentkit-landing.md`.
- `docs/external-plan-review.md` Triage guidelines caveat Write residuals when closeout is depth-capped or Still open is process-only (ADR `2026-08-11_plan-audit-residuals-termination`).
- Audits Claude reviewer default is `sonnet` (classifier-capable) so `--permission-mode auto` can run. `advisorModel` stays `opus` (escalate only). Explicit `reviewerModel: "haiku"` remains valid and cannot run auto (ADR `2026-08-14_audits-haiku-auto-permission-amend.md`).
- Cursor hook resolution boundary decided and surfaced: `.cursor/hooks/agent/session-start.sh` now emits a degraded-mode `additional_context` diagnostic (still exit 0, stateless per session) when `resolve_agent_kit` fails, instead of a silent `{}`; the other four adapters (`guard-shell`, `after-edit-schema`, `secrets-prompt`, `pre-compact`) stay fail-open silent by accepted design. Boundary documented in `docs/marketplace.md` ("Hook resolution boundary"), smoke checklist section 4 aligned, and both branches pinned by `node --test scripts/hook-session-start-diagnostic.test.mjs`.

### Fixed

- Generator `renderProjectContext` fills the Relevant skills table from installed skill/component rows (generated empty-state when none) instead of a hardcoded `(none yet)` singleton that ignored live `componentResults`.
- Preferred-browser `openBrowser` no longer short-circuits to detached `spawn` when `spawnFn` is injected without `spawnSyncFn`. `runPreferred` always uses `spawnSync`/`which` (then detach on linux). Hermetic tests inject `spawnSyncFn`.
- `pnpm landing:sync` fails closed while `UPSTREAM-DESIGN-FIX-PROMPT.md` still has unchecked tasks. Apply the prompt in Claude Design first, or waive with `--waive-upstream-prompt` / `LANDING_SYNC_WAIVE_UPSTREAM_PROMPT=1`.
- Dogfood Unprocessed parser skips the markdown table row immediately before a separator (so headers like `Nota` are not items) and ends the section on a Processed heading even without the word Files.
- Dashboard starters `start.mjs` and `start-broadcast.mjs` pass `realpathSync` into `resolveContextConfigPath` (parity with `serve.mjs` and the CLI), so symlink-escape checks are not skipped.
- Cursor-awareness inventory walk-up stops at the nearest `.git` (file or directory) when that directory has no `docs/cursor-native-audit.md`, so a nested consumer checkout does not inherit a parent kit's Open actions.
- Public sync: missing or unreadable `scripts/public-sync.denylist` fails closed (exit 1) instead of loading zero extra patterns. A present comments-only extra-pattern file still dry-runs.
- Public Path C CI: skip factory-only CLI tests when repo-root `CLAUDE.md` / `.claude/commands/agent-kit.md` or `registry/personas/core` are absent (those paths are not in the public-sync allowlist; `registry/**` is public-owned). Recurrence of `errors/2026-07-24_public-sync-ci-test-portability.md`.
- Mission Control Plans tab / Checklist progress fill now matches to-do truth: the numerator counts terminal to-dos (completed + cancelled, mirroring `TERMINAL_TODO_STATUSES`/`todoStats` in `dashboard/lib/semantic-model.mjs`), so the bar reaches 100% whenever the lifecycle pill reads COMPLETED (previously a plan with any cancelled to-do could never fill past its completed-only count). `progressLabel` keeps the honest completed count and appends `· N cancelled` when present; `mergePlansForUi`'s fallback lifecycle mirrors `todoStats.open === 0`; `enrichPlans.progress` exposes `cancelled`/`terminal` counters as the single counter SoT. Vitest pins in `plugin-ux-validation.test.ts` + `semantic-model.test.ts` lock the math, label, fallback, and the completed-pill ⇒ 100% invariant.
- Mission Control progress bars render a readable track and non-error colors: track upgraded from the 4px `var(--border)` hairline (invisible at 0%) to 6px `var(--border-active)` with 3px rounded ends, and `progressColor` returns green at 100% / neutral blue otherwise — low progress no longer renders red like an error state. Shimmer stays keyed to lifecycle `executing` only (never queueRole).
- Cache lock hardening (multi-workspace install isolation residuals A–D): `acquireCacheLock`'s ENOENT retry now backs off with the jittered `LOCK_RETRY_MS` delay, re-creates the vanished parent directory, and reports a distinct timeout cause (was a ~3.4k syscalls/sec hot loop with a misleading "Another install may be stuck"); `releaseCacheLock` claims the owner file atomically (rename + verify + restore-on-mismatch) instead of check-then-`rm -rf`, so a stale-reclaim + successor republish can no longer lose the successor's lock; `writeLockOwner` adds a per-write tmp nonce and refreshes are serialized with an in-flight guard; a corrupt/missing owner file is healed on refresh so the fail-closed release cannot strand the lock until stale reclaim. New regression tests cover the ENOENT compensator, successor restore, and refresh heal/no-touch paths.
- Install command generic failure path (residual E) now sets `process.exitCode = 1` and returns instead of `process.exit(1)`, so the recovery hint cannot be truncated on piped stderr; stale-reclaim mtime semantics documented and pinned by test (residual F: the lock dir mtime tracks the last owner refresh, so reclaim measures liveness, not acquisition age); unused `rmdir` import dropped (residual G).
- HealthCenter fallback token pin hardened (health R1): new positive shape anchor for the `return HEALTH_SEVERITY_CHROME[sev] || { … }` form fails loudly if the fallback is refactored (`??`, extraction), and the negative token pin is whitespace-tolerant (`\s*`) so a line-wrapped return or double space can no longer skip it silently; regex stays bounded to the fallback object. Mutation-verified: H1/H2/H4 fire the pin, H3 fails the anchor.
- Factory tracked `git-hooks/pre-commit` runs the main/master abort first, then `.cursor/hooks/pre-commit/` JSON validation and secrets scan when that directory exists (ADR `2026-08-14_factory-pre-commit-composed-chain.md`). Consumer clones without that directory still get the main-guard. Install/reinstall remains HITL. Pin: `scripts/git-hooks-pre-commit-composed.test.mjs` (in `pnpm test:root-node`).
- `agent-kit cursor-awareness --check --json` includes `inventoryRoot` (absolute resolved inventory directory, or `null` when walk-up fails). Relative `inventoryPath` / `featuresPath` are unchanged.
- Cursor-awareness prefs and `--stamp` read/write `.cursor/context/config.json` under the resolved `inventoryRoot`, not the caller cwd. When walk-up returns null, `--stamp` does not create a `.cursor/` tree at the caller cwd.

## [5.1.0] - 2026-08-13

### Added

- CLI visual kit: in-process ANSI spinner frames, space marks, and rotating Mission Kit tips on welcome, grouped help, long-running commands, run-plan ticks, and audits wait heartbeats. Motion off under `NO_COLOR`, `CI`, non-TTY, and `AGENT_KIT_REDUCED_MOTION=1`. Runtime deps stay `@clack/prompts`, `citty`, `kolorist`. See `.cursor/memory/decisions/2026-08-13_cli-visual-kit-space-chrome.md`.
- Mission Kit adoption comms loop (community skill `mission-kit-comms`, agent `.cursor/agents/mission-kit-comms.md`, channel map/calendar/templates, fail-closed local draft script). Drafts only; HITL Ask before any public post. Not Core Pack; not auto-posting; Cursor Marketplace submit stays parked.
- Audits atomic wait: launcher persists arm epoch / deadline / remaining budget in `.cursor/context/audit-wait/<slug>.json` (not HANDOFF). Chat AwaitShell uses `waitSliceSeconds` (default 90); CI/headless may use the full remaining `waitTimeoutSeconds` (default 900). Early-ready and freshness `0|3|4` stay. See `.cursor/memory/decisions/2026-08-13_audits-atomic-wait-reviewer-fallback.md`.
- Audits reviewer cascade: `backend: "auto"` uses Claude when usable, else Cursor Agent writing the same `plan-monitor-*.md` contract. Pinned `backend: "claude"` keeps tip+no-op when Claude is missing. Claude quota empty (`AGENT_KIT_AUDIT_CLAUDE_QUOTA_EMPTY`) is not the Cursor tick API/usage-limit hard-stop.
- Audits model routing: Claude review spawn uses `reviewerModel` (default `haiku`); `advisorModel` (default `opus`) runs only when the monitor marks `<!-- audits-advisor-escalate -->`. Implementer model is stamped at arm (`--implementer-model` / `AGENT_KIT_AUDIT_IMPLEMENTER_MODEL`, default `auto`). Same-family reviewer is refused (including Auto/Auto). The reviewer prompt is a findings-contract against the git delta plus the plan, not a second implement pass.
- ADR: Claude Code dynamic workflows and ultracode stay Claude-native. Agent Kit records a docs-only thin adapter (no ultracode runner, no `--backend claude` ticks, distinct from kit-load and audits). See `.cursor/memory/decisions/2026-08-13_claude-cli-ultracode-orchestration-thin-adapter.md`.
- Claude CLI kit-load: pack contract (`docs/claude-cli-kit-load.md`), generator snippets, factory `CLAUDE.md` + `/agent-kit`, and getting-started / audits / A7 boundary. Install emits root `CLAUDE.md` and `.claude/commands/agent-kit.md` (skip if present). Distinct from audits, `--backend claude` ticks, and Action A7 (ADR `2026-08-13_claude-cli-kit-load-bootstrap.md`).

### Changed

- Mission Control Config audits backend is no longer Claude-only: `auto` / `claude` / `cursor`, plus writable `reviewerModel`, `advisorModel`, `waitSliceSeconds`, and `waitTimeoutSeconds`. L0 `/run-plan`, `/run-plan-all`, and `/plan-external-review` document the wait-slice and reviewer cascade. Dogfood `cursor_audit_cursor_auto_fallback_20260813.md` is Processed with a Fix-now pointer to the atomic-wait ADR.
- `/git-prod` documents the authorized post-Ask push form `ALLOW_MAIN_PUSH=1 git push origin main` (inline prefix, not a session export). Bare `git push origin main` stays denied. CLI guard already shipped; this closes the L0 gap for agent-kit-startup/agent-kit#38.
- Factory dogfood bridge for git-staging dirty-tree spine drift (public issue #41). Acceptance is against factory `staging` wording; public tree updates on the next promote.
- `/handoff` and the git-workflow rule now point at the same `/git-staging` inventory → theme-bucket SoT (`autogit/gitupdate.md`). Loop/orchestrated aliases already follow `/run-plan` closeout. Factory has no `/recupera-staging` command file.
- `/run-plan` tick closeout no longer skips "trivial" HANDOFF/memory diffs. Those paths ship as a `docs(memory):` / `chore(kit):` bucket via `/git-staging`; broad `git add` of unrelated monitor WIP into a product commit stays forbidden.
- `/git-staging` inventories the dirty tree and ships every safe theme-bucket (product vs `docs(memory):` / `chore(kit):`) instead of stop-and-quiz when soft kit paths look "out of the current flow." Warn/add-by-name still forbids sweeping monitor WIP into a product commit. Ask HITL stays on `/git-prod`. Public issue #41.
- Naming glossary tighten (ADR `2026-08-06`): Mission Kit / MissionKit = product; Agent Kit = CLI, npm, slash commands, install manifest, and pack only; Mission Control = dashboard shell and tabs. Residual product-voice Agent Kit openers updated (CHANGELOG H1, bootstrap, capability-inventory, cursor-3-features, getting-started, docs index, DEVELOPMENT naming table). npm/CLI/slash/manifest identifiers and marketplace `displayName` unchanged.
- Post-publish D2 dogfood closed: blank-folder `npx @dadado/agent-kit-cli@5.0 install` against npm `latest` 5.0.0 passed five assertions + Path C dashboard HTTP 200; checklist After-publish rows and ship-5.0 npm/npx monitor R15 Closed-by updated (no retag).
- Forward note (do not rewrite `[5.0.0]`): the released evidence-gate "green again" line overstates a staging-red. CI at the predecessor SHA already had Evidence checks success; the red was a local worktree with untracked monitors.
- `docs/evidence/npm-pack-5.0.0-2026-08-11/` is a pre-tag proxy (18 packed files) and is superseded by published npm `5.0.0` (`dist.fileCount` 23, shasum `203db8ec…`). See that directory README. The JSON is left as history, not rewritten.

### Fixed

- `agent-kit update --check` honors `--registry` (local checkout): compare against that source's version and L0 drift instead of the public latest tag; JSON `registryUrl` / `registryRef` report the resolved source (agent-kit-startup/agent-kit#37).
- `agent-kit dashboard-broadcast` window and process title used the CLI package folder `cli` when snapshot env was missing. Spawn now sets `MISSION_CONTROL_REPO_ROOT` and titles from the workspace basename.

## [5.0.0] - 2026-08-12

### Fixed

- `agent-kit cursor-awareness --check`: walk up from `--cwd` to find `docs/cursor-native-audit.md` (fixes false Missing inventory when the shell is under `packages/cli` or another nested path); consumer/missing-docs path returns an actionable `--cwd` hint. Native-audit Action table: A5 Done (root `AGENTS.md` present), A4 Partial with dual-lane next step, A7 Open with scoped multi-IDE next step; A6 unchanged.
- Pre-v5.0.0 evidence gate: R14-pair mid-batch monitors `plan-monitor-fix-staging-ci-and-queue-end-product-residuals.md` and `plan-monitor-close-ship-5.0-npm-npx-install-residuals.md` with `_index.md` Audits rows and regenerate `docs/evidence/knowledge-classification.json` so `pnpm evidence:knowledge-classification:check` is green again (Still open A from ship-5.0 clean pre-git-prod gate).
- Pre-v5.0.0 tag gate: re-verify lint/typecheck/tests/deny-links/evidence/landing/Path-C-pack on staging `71dbbae`; persist matrix at `docs/evidence/runtime/ship-5.0-pre-tag-green-gate-2026-08-12.md`; R15 Closed-by A/B on `plan-monitor-ship-5.0-clean-pre-git-prod-gate.md`. No tag; no `/git-prod`.
- Landing closeout: factory CI runs `pnpm landing:build` + `landing:build:check`; Align Closed-by pointer notes public LICENSE still pending `/git-prod`; R15 Closed-by appends on the five queue-end monitors (Design SoR re-absorb + clipboard success-path evidence still owed before next sync).
- Mission Control broadcast: live `missionkit.io/mc/open.html` matches repo harden (R1 verified by sha256); `start-broadcast` degrades to LAN/token print when share encode rejects non-RFC1918 primary LAN (Tailscale 100.64/10); HTTP-level serve auth matrix covers `/open` + `/open.html` without token vs token-gated data.
- Mission Control preferred-browser residuals: CLI uses `resolveContextConfigPath`; OS-default and fallback opens detect failure before claiming success; reject win32/`cmd` metacharacters `" % ^ ' = , +`; expand hermetic which/win32 spawnSync tests; ADR trust-boundary + failure-honesty updated.
- Dogfood L0 nits: `/run-plan-all` per-plan worker template states orchestrator already skimmed Unprocessed; drop inert PO dogfood `read_scope` paths; promote `/continue-plan` dogfood preflight to its own hard stop (runs regardless of `externalPlanReview.preflight`); overlay hash set +2.
- Dogfood Unprocessed parser: accept markdown table rows and numbered list items; terminate the Unprocessed section on any `Processed Files` heading (stops mixed H2/H3 leaks).
- Knowledge-classification CLI: default to the handoff fixture and refuse baking live `.cursor/HANDOFF.md` into the tracked ledger unless `--allow-live-handoff` (prevents repeated Evidence-check red after bare `node …mjs` regenerations).
- Staging Evidence checks: regenerate `docs/evidence/knowledge-classification.json` via `pnpm evidence:knowledge-classification` (handoff fixture) and R14-pair five queue-end plan monitors plus `_index.md` Audits rows so `evidence:knowledge-classification:check` is green again.
- missionkit.io install / prompt copy CTAs: await clipboard writes, show honest failure UI (not optimistic ✓), and fall back to `execCommand` when the Clipboard API rejects; decorative "Copy plan path" / "Copy /git-staging" mock buttons marked disabled. Built via `landing:build`, deployed to Hostinger; Design SoR re-absorb notes in `UPSTREAM-DESIGN-FIX-PROMPT.md`.
- Mission Control preferred-browser residuals (A–H): validate `preferredBrowser` as an app/binary name (reject path separators and shell metacharacters); attach spawn `error` handlers and fall back once to the OS default opener with honest starter messages; align `start-broadcast.mjs` preference root with `resolveSnapshotRepoRoot`; share `normalizePreferredBrowser` / `OS_DEFAULT_TOKENS` with the CLI; document per-platform values and factory/CLI-only `/dashboard-broadcast` slash; expand hermetic tests (`win32`, `spawn-failed`, `invalid-url`, fallback). Pack-gate hygiene **I** remains on broadcast F8. ADR `2026-08-11_mission-control-preferred-browser.md`
- Dogfood Broad Intake / sessionStart now accept consumer `## Unprocessed Files` as well as factory `###` (parser ends on same-or-higher heading); `/dogfood` pins H3 on new consumer writes; ADR decision 2 append-only correction; bucket-count prose uses table-as-SoT (no hardcoded numeral); `/run-plan-all` orchestrator owns Unprocessed preflight (workers skip re-recite); `docs/external-plan-review.md` Broad Intake row names the dogfood bucket
- Cache lock release fail-closes when owner metadata is missing, unreadable, or mismatched (no longer deletes a successor's lock during the mkdir → owner publish window); owner.json is published via temp file + rename; install `RootRefusedError` matches update (`process.exitCode = 1` + return) so cleanup/finally stay reachable
- Crew Monitor structural pin (residuals E/F from `close-crew-glyph-avatar-still-open`): `expectBadgeIsRowSiblingBeforeActor` now whole-template-counts `${chipHtml}` / chip classes to zero and requires exactly one `${badgeHtml}`, closing the half-locked sibling gap left by the retired feed-label helper; empty-template assertion names the `crewMonitorRowRenderTemplate` marker for clearer diagnostics
- `npm pack --dry-run --json` now receives clean JSON on stdout because the CLI dashboard prepack sync message is written to stderr.
- Close multi-workspace install isolation residuals D2/L1/L2/L4/P2/P3: mode-independent root guard for `--yes`/`$HOME`/`/`/no-git+no-manifest with `--force-root` escape hatch; cache lock ownership token (PID/UUID) with mtime refresh and ownership check before stale reclaim/release; hold cache lock across install/update/add/diff/contribute registry copy; refused `update` exits non-zero; `dashboard-broadcast.md` derives `MC_PORT` from repo root; `install.md` Port B notes chat-install Ask as the `confirmProjectRoot` equivalent. D3/L3/P1 were already fixed at HEAD (see `.cursor/memory/plan-monitor-multi-workspace-install-isolation.md` Closed-by section).
- Close vscode-first-install dashboard onboard residuals C/E/K/J-vscode: skip-if-exists guard for `.vscode/settings.json`, `.github/copilot-instructions.md`, and `.vscode/security-review.agent.md`; generated artifacts registered in `protectedPaths` and `PersonalizationResult.items`; `generator/vscode.test.ts` pins the guard; `docs/getting-started.md` splits `npx -y` (suppresses `npx`'s own confirmation) from CLI `--yes` / `AGENT_KIT_YES=1` (skips project-root prompt); `terminal.test.ts` pins `isNonInteractive` for CI, `AGENT_KIT_YES`, and `stdin.isTTY`. A/B fixed at HEAD; D2 owned by multi-workspace plan; F/G/H/I out of scope.
- Close BIGFIX PTY monitor still-open residuals R1–R7: `build` job checkout now uses `fetch-depth: 0`; risk-hotspot scorer no longer depends on a shallow-unresolvable git range; knowledge-classification `--check` ignores commit provenance fields; ledger census scopes to tracked paths; HANDOFF Gaps updated to honest red-build voice; behavioral tests added for `wait_for_pty_progress` banner-baseline and deadline logic; liveness probe for cap/warn concurrent-arm refusal documented as backlog
- Config persona Inherit default sends null to clear a stored mode override (guards merge delete path)
- Overlay update: end-to-end ledger-absent evidence that known-shipped files refresh while customized peers stay preserved (`docs/evidence/overlay-update-preserve-refresh.md`)
- SECURITY.md: private vulnerability reporting preferred first when enabled; public no-detail issue is fallback; PVR enable remains repo-admin HITL
- CLI welcome helmet outline uses `HELMET_OUTLINE` via trueColor; test asserts rendered ANSI

- CLI welcome grouped help: await citty `Resolvable<CommandMeta>` in `help-groups.ts` and accept generic `CommandDef<T extends ArgsDef>` so `pnpm typecheck` and `packages/cli` DTS build pass after the bare-invoke welcome work
- Regenerated `docs/evidence/knowledge-classification.json` and tracked three queue-end plan monitors with paired `_index.md` Audits rows so `evidence:knowledge-classification:check` is green
- Ship `packages/cli/LICENSE` in the published package `files` list so npm tarballs include PolyForm Noncommercial text
- Landing Mission Control demo (`landing-missionkit/remote/mc`): refresh `#mc-mock-data` Current Mission agent to `Tech Lead` and feed labels to design-v2 wire tokens (`Eng` / `SQ`). The tracked snapshot does **not** ship product `CREW_ACTOR_MASK` / `crewActorRole`, so the iframe still renders wire tokens verbatim (not long display masks). Correcting the earlier false claim that fixtures were display-masked; demo lexicon restoration waits on product-snapshot regen or Design export → `landing:sync` (do not hand-edit `remote/` as SoT). See `docs/agentkit-landing.md`
- Evidence anti-overwrite: `generate-codebase-findings.mjs --write` preserves on-disk reviewed coverage batches; non-mutating findings/hotspots checks ignore HEAD-volatile `generatedAt` / working-tree digest fields
- Backfilled 11 registry skill hashes into `KNOWN_SHIPPED_OVERLAY_HASHES` and pin registry SKILL.md coverage in Vitest
- Capability inventory: regenerate launch-announcement anchors, restore SHA-verified counts, document factory-only `/public-issue-triage` counting policy
- Capability inventory: re-verify README positioning anchors against HEAD (Anchor L# column) and point verified-against SHA at `7fdb03c`
- Config tab: persona mode "Inherit default" skips empty mode overrides; document `/api/config` token exemption in write verification matrix
- SECURITY.md: list working private maintainer channel first while public PVR remains disabled
- CLI welcome nits: `guard` meta `(shell, prompt)`, column-aligned hints, broader CI env detect, `hasCliSubcommand` tests, helmet outline uses light text color
- `KNOWN_SHIPPED_OVERLAY_HASHES` was missing `.cursor/skills/core/docs-repo/SKILL.md`, so an unedited consumer copy of that skill was misread as customized and never refreshed by `agent-kit update`. Ledger refreshed to 75 entries (prior hashes retained)
- Overlay anti-overwrite: backfilled current hash for `.cursor/commands/dogfood.md` in `KNOWN_SHIPPED_OVERLAY_HASHES` and added a Vitest pin that every L0 overlay artifact body is present in the ledger (closes residual L3 drift that permanently stalled unedited consumer refreshes)
- Evidence anti-overwrite (AUDIT-001 follow-through): `generate-codebase-findings.mjs` and `score-codebase-risk-surface.mjs` refuse to rewrite reviewed JSON unless `--write` / `--fix`; package.json generators pass `--write`; pin test asserts every `evidence:*:check` script stays non-mutating
- Risk-hotspot scorer additionally excludes `.cursor/plans/` from the product corpus so the manifest is independent of gitignored local backlog files; `docs/evidence/codebase-risk-hotspots.json` regenerated
- Closed staging-evidence R14 still-open residuals A–G: verified R1 allowlist pin reconciliation, corrected `close-staging-evidence-checks-r14-index.md` Closed-by B/C honesty, added HANDOFF Gaps voice / merge-gate ownership / R15 provenance notes to `close-staging-evidence-checks-r14-a-d-residuals.md`, and qualified the `_index.md` `evidence-checks-green` tag to `evidence-checks-green-at-98e0cba`
- Closed MC health healthcenter R1–R3 still-open residuals: removed the fallback-specific negative pin at `packages/cli/src/dashboard/plugin-ux-validation.test.ts` (then believed covered by the broader scan), bounded the remaining `HEALTH_SEVERITY_CHROME` pin to the object literal scope so unrelated `token:` strings below the literal do not fail the severity-chrome test, and noted R14 batch monitor hygiene (later corrected as already closed by `a9498ca`)
- Closed landing Mission Control session production-shot residuals B-H: documented the canonical `missionkit.io` cutover and five-asset legacy rollback bundle, differentiated Mission Control tab copy, refreshed inventory wording, aligned the 20x20 logo spec, and exposed row/image labels without a frame `role="img"` subtree trap
- Landing legacy rollback truth (R1–R5): removed the false self-contained claim for blob `d0e43278cda5`; documented that no production-shot single-file artifact exists (CSS-mockup blob `11197c8db22f` @ `611c232` is the last pre-shot self-contained file); switched both legacy HTML files to root-relative `/dashboard/` + `/assets/production/` paths; dropped the stale worktree byte-identity assertion; refreshed source-monitor Audits tags

- Mission Control Healthcenter residuals R1–R3 (post-PR #632): drop unread `token` from all `HEALTH_SEVERITY_CHROME` severities and fallback; correct false comment that tied `token` to `[data-sev]` CSS; remove redundant E3 pin and assert no chrome `token` field; document SoT `dashboard/dashboard.html` (never gitignored `packages/cli/dashboard/` mirror) in plan template and plan-routine
- Staging-evidence R14 residuals A/C (post-PR #626/#627): R15 Closed-by cites on public-ci-skip (R1/R4) and landing-v1-v6 (B) monitors for `743de13` / PR #626; R14-pair `plan-monitor-close-staging-evidence-checks-r14-index.md` with its `_index.md` Audits row and regenerate knowledge-classification ledger (B/D note-only; merge-gate enforcement deferred to public-ci-skip R8)
- Crew Monitor residuals R1–R4 (post-PR #631): replace inert whole-file avatar↔chip proximity regex with render-block structural pin (`feedSegSpans[0] + chipHtml` + no `${chipHtml}` between avatar and feed-label); regenerate `docs/evidence/knowledge-classification.json` and R14-pair the close monitor with its `_index.md` Audits row (PR #637/#638)
- Landing v1–v6 monitor residuals C/D/E: split runtime-captured counts from source-of-record values in `docs/evidence/runtime/landing-a11y-a-e-2026-08-01/` (new `sot-counts.txt` with "not served" header; `live-counts.txt` reduced to runtime capture); qualify README follow-on as source-of-record not yet served and mark pinned WP URL deprecated; reword wpautop guard comment in landing SoT files to avoid literal `<br>` (grep-clean); refresh `.cursor/project-context.md` product version and npm CLI lane `4.8.4` → `4.8.9`. A delegated to deploy residuals plan; B to R14 companion.
- Mission Control Healthcenter residuals (E1–E3): widen git Autofix to `git init && git commit --allow-empty` (zero-commit repos); unify memory path CTA to `Copy path` with README; drop unused `token` on aggregate `HEALTH_SEVERITY_CHROME.error`
- Mission Control Healthcenter residuals (C/E/F/G/I): prune unreachable per-check `error` chrome; remap Autofix for `handoff`/`git`/`memory`; drop dead `healthCheckKeydown` / `showHealthInfo` / `.health-message`; scope seven-check test to `HEALTH_CHECK_META`
- Landing static SoT: lighten `--text-muted` to `#7f93a8` (WCAG AA on card/gradient); document footer CTA cluster; rewrite `live-counts.txt` as real newlines; note dead `br` guard and unused purple contrast trap

### Added

- Mission Control broadcast Share URL mask: `dashboard:broadcast` / `agent-kit dashboard-broadcast` print a cosmetic Mission Kit (or BYO) share link (`https://missionkit.io/mc/open.html#v1.…` by default). The Share URL embeds the live token (same secret handling as the raw token); soft TTL is advisory. Fragment stays client-side; not a WAN relay. Resolver rejects non-private targets; BYO base must be HTTPS (loopback http allowed for local preview). Env: `MISSION_CONTROL_SHARE_BASE`, `MISSION_CONTROL_SHARE_TTL_SEC` (`0` = never), `MISSION_CONTROL_SHARE_SHOW_LAN`. ADR `2026-08-11_mission-control-broadcast-url-mask.md`
- Mission Control broadcast share residuals: default share base uses live `…/mc/open.html`; pack gate asserts `dashboard/lib/**` + `open.html`; `--no-open` help matches Share-primary print; auth-gate tests cover `/open` + `/open.html` exemption matrix.
- Mission Control preferred browser: shared `dashboard/lib/open-browser.mjs` opens at most one OS browser (config `missionControl.preferredBrowser`, env `MISSION_CONTROL_PREFERRED_BROWSER`, CLI `--browser`); `--no-open` / `MISSION_CONTROL_NO_OPEN` still skip. Slash `/dashboard` stays IDE MCP only; `/dashboard-broadcast` is one surface (OS preferred or IDE verify). ADR `2026-08-11_mission-control-preferred-browser.md`
- Broad Intake **Unprocessed dogfood** bucket (factory `dogfood/README.md` or consumer `.cursor/dogfood/README.md` `##` or `### Unprocessed Files`) on `/start-project`, `/backlog-add`, and Write residuals; advisory preflight on `/continue-plan`, `/run-plan`, and `/run-plan-all`. Same triage labels; never auto-analyze. ADR `2026-08-11_dogfood-unprocessed-broad-intake-bucket.md`
- Community health C–F residuals: `scripts/check-public-deny-links.mjs` now scans `.github/**/*.{yml,yaml}` (issue-template forms, CI) in addition to markdown, with three new tests (9/9 pass). ADR `2026-08-05_community-health-files-live-under-github-dir` point 5 corrected to "adapted in Enforcement section only". `docs/CONTRIBUTING.md` Standards bullet names both repos explicitly (`main` for public, `staging` for factory). `.cursor/memory/_index.md` trailing newline added.
- Design system pointer doc (`docs/design-system.md`): Claude Design project id (`4451a0e9-5258-45cd-91f7-a837bdcbde81`), upstream/downstream surface map, code-wins-on-divergence rule, `--text-muted` token divergence note. Crosslink added to `docs/agentkit-landing.md`. Comment added in `dashboard/dashboard.html` beside `--text-muted: #6d8094` citing the landing AA exception (`#7f93a8`). Closes residuals A+D from transport monitor `plan-monitor-design-system-transport-claude-design.md`; B/C/E/F noted as operator-decision or superseded
- CLI bare-invoke welcome: branded Mission Kit helmet ASCII, `agent-kit` / `@dadado/agent-kit-cli` version line, print-and-exit utility hints (`--help`, `doctor`, `status`, `dashboard`, `init`); `NO_COLOR` / CI / non-TTY plain fallback; grouped root `--help` (SETUP / MISSION / DASHBOARD / INTEGRITY). Does not reuse run-plan persona banners. Dual-name ADR `2026-08-06_mission-kit-vs-agent-kit-naming`
- Factory-only `/public-issue-triage` slash command for maintainers: list, classify, comment, label, and close incoming issues on `agent-kit-startup/agent-kit` with HITL gates; omitted from L0 install and excluded from public-sync; bridges optionally to dogfood, memory WRITE, or `/backlog-add`. ADR `2026-08-05_factory-only-public-issue-triage-command`
- Dogfood inbox notes (2026-08-05): external design source-of-record gaps when a deploy artifact moves off-repo; `/run-plan-all` queue orchestration pitfalls (inferred park written to HANDOFF, refused-command retry, stale audit-session pile)
- Plan monitors (post-hoc): `design-system-transport-claude-design`, `github-community-health-profile` (paired `_index.md` Audits rows)
- Crew Monitor real-time rows for two activity classes the operator previously could not see at all. `subagent` rows track Task worker lifecycle (`running` / `done` / `failed`) read from the worker transcript's terminal record under `~/.cursor/projects/<slug>/agent-transcripts/<parent>/subagents/`, labelled with the dispatched worker type and the to-do id lifted from the dispatch prompt. `plan_review` rows point at each recent `plan-monitor-*.md` and say whether it is still awaiting triage. Both kinds are additive to `MONITOR_ACTIVITY_KINDS`; both are bounded by the same recency / size / count discipline as the existing prompt and report collectors, and both degrade to an empty list rather than an error state. Flight Log and the attention inbox keep sole ownership of triage - a `plan_review` row is a pointer and never marks anything reviewed
- Crew Monitor row density toggle (compact / comfortable) in the card header, stored under the namespaced `agent-kit:monitor-density` key and restored before first paint. With no stored preference the mode is auto-picked from viewport width (comfortable at >=900px). Comfortable rows wrap the label to at most two lines instead of hard-truncating a token mid-word; the `labelFull` title tooltip stays required in both modes, because the display label is still capped upstream
- GitHub community health profile: `.github/CODE_OF_CONDUCT.md` (Contributor Covenant 2.1), `.github/SECURITY.md` (private disclosure via GitHub private vulnerability reporting, supported versions, documented Mission Control loopback / sandbox-disabled posture as out-of-scope-by-design), `.github/SUPPORT.md` (question routing, `doctor --json` first), `.github/ISSUE_TEMPLATE/` (bug + feature forms, `config.yml` with blank issues disabled and contact links), and `.github/PULL_REQUEST_TEMPLATE.md` mirroring the `docs/CONTRIBUTING.md` quality gate. All files sit under `.github/` so `scripts/public-sync.manifest` covers them via the existing `.github/**` include - no allowlist delta. `docs/CONTRIBUTING.md` stays the CONTRIBUTING source of truth (GitHub discovers `docs/`), and README Contribute plus the docs index carry thin cross-links
- Cursor Marketplace packaging: `.cursor-plugin/plugin.json` now declares explicit component paths (`rules`, `skills`, `agents`, `commands`, `hooks`) plus `logo`, `homepage`, and an object-shaped `author`. Without those entries the plugin would have listed with zero components, since Cursor's default discovery reads `rules/`/`skills/`/`agents/`/`commands/` at the repo root and Agent Kit keeps everything under `.cursor/`. `skills` points at `.cursor/skills/core` — one level deeper than the obvious path, because discovery only matches direct children holding a `SKILL.md` — which also keeps stack skills on `agent-kit add`
- `name` + `description` frontmatter on all 27 files in `.cursor/commands/`, required by the Marketplace submission checklist. `name` matches the existing filename slug, so no slash command was renamed
- Landing build pipeline for missionkit.io: `landing:sync` (Claude Design zip export → `.cursor/context/landing-missionkit/remote/`, React vendored and SRI-verified against the hashes the design runtime declares), `landing:build` / `landing:build:check` (derives the asset list from the canvas; drops unreferenced stylesheets; self-hosts React; injects a static `<title>`/OG head for crawlers), and `landing:serve` (loopback stage with Range support and `no-store`, for hands-on testing before deploy). Self-containment is proven by an offline headless render, not asserted: DOM byte-identical with all external DNS blocked, zero unresolved bindings
- Landing deployed to `missionkit.io` via the design-runtime bundle: favicon (`assets/logo.svg`), Open Graph image (`assets/hero-astronaut.png`), full Twitter Card with `summary_large_image`, and `build-landing.mjs` crawler `<head>` inject extended to mirror icon, `og:image`, `twitter:image/title/description` with absolutized URLs. P1-1 (YouTube-on-load before modal open) fixed upstream: the demo modal iframe now uses a lazy `demoSrc` binding (empty at rest, set only in `openDemo`, cleared in `closeDemo`), so first-paint issues zero external requests. `docs/agentkit-landing.md` rewritten for the new pipeline; `check:landing-body-equality` guard retired; legacy `.cursor/context/landing-agentkit/` files kept for rollback reference only
- Public-sync compatibility evidence for the README and public maintainer guides: `docs/evidence/runtime/public-sync-readme-residuals-2026-08-11.md` records the allowlist dry-run, guard tests, and deny-link scan

- Multi-workspace install isolation: CLI root-confirm guard (`confirmProjectRoot`) on both `install` and `update` commands; directory-lock (`acquireCacheLock`) serializes concurrent `~/.cache/agent-kit/registry/` refreshes; ADR surfaces matrix (L0 per-project, cache shared, MC per-workspace port); `/dashboard-broadcast` kill guidance aligned with never-kill-foreign-workspace
- IDE-agnostic CLI install resilience: `--yes` flag and non-interactive terminal detection (`isNonInteractive`) for CI, VS Code output panels, and piped stdin; actionable error classification for EPERM, exit 255, registry 403, and network failures with recovery steps
- Dashboard first-failure UX: structured recovery message when `dashboard/start.mjs` is absent in L0-only consumer trees, naming four resolution paths (upgrade CLI, env var, sibling, direct script)
- VS Code onboard path: `generateVSCodeArtifacts` wired into personalization flow (`.vscode/settings.json`, `.github/copilot-instructions.md`, optional `.vscode/security-review.agent.md`); IDE-agnostic readiness docs with CLI equivalents table and slash-less onboard checklist
- Registry clone error messaging: auth/access vs network vs generic failures with actionable recovery in `resolve.ts`
- Dogfood bridge: consumer install-fallback and dashboard-runtime-block notes (2026-08-02); memory errors for npm-cache EPERM/exit-255 and dashboard-host-missing/registry-403
- Mission Control landing production shots: four PNGs under `assets/production/` (Current mission, Checklist, Crew Monitor, Flight Log); design sources stay local under gitignored `assets/design/`
- Mid-batch plan monitors (6) for residual closeouts (crew-monitor R1–R3, docs-indicative A–L, mc-chrome-icon A–F, mc-health R1–R3, public-ci-skip R7–R10, staging-evidence R14 A–D) with `_index.md` Audits rows; knowledge-classification ledger regenerated
- Dogfood note: `/git-prod` should prove tag CI green on the close-release commit before creating or pushing an annotated `v*` tag
- CI Registry catalog parity: `node scripts/build-registry.mjs && git diff --exit-code registry/registry.json` so SKILL frontmatter ↔ `registry/registry.json` drift fails the build
- `docs/DEVELOPMENT.md`: factory topology, local CLI loops, and public-sync awareness for maintainers (root README stays consumer storefront)
- Onboard domain-skills scaffold: after essentials are ready, `/agent-kit-onboard` offers a HITL `Scaffold domain skills` / `Defer` / `Skip` gate before finish-setup / `/start-project` CTAs, reusing install-time personalization/doctor evidence and recording the outcome in `onboarding.domainSkills` (shipped as squash `d00fb50`; public `agent-kit-startup/agent-kit#36` closed later via residuals with cross-repo evidence comment)
- Queue-end plan monitors (7) under `.cursor/memory/` with triage headings; `_index.md` Audits rows R14-paired (including crew-monitor + docs-indicative); knowledge-classification ledger regenerated
- Evidence checks merge-gate policy: ADR `2026-08-01_evidence-checks-merge-gate` (no silent continue-through-red; HANDOFF Gaps honesty)
- Docs indicative; delivery truth: always-apply read-time section in `docs-professional-standard`, ADR `2026-08-01_docs-indicative-delivery-truth`, tightened external-review prompt/monitor templates (evidence-backed findings; no filler)
- CI private-origin allowlist pin: Vitest asserts `github.repository == 'agent-kit-startup/agent-kit-dev'` remains in `.github/workflows/ci.yml` (Path C remirror guard)
- Static landing deploy artifact `.cursor/context/landing-agentkit/index.html` (full document wrapper over redesign SoT)
- Landing Product proof: four alternating MC rows (L/R/L/R) with MC product header chrome (logo + Mission Control + workspace) replacing browser-chrome mockup; production PNGs from `assets/production/`; a11y labels per row
- Landing workflow copy: seven narrative sections in `COPY.md` (onboarding, orchestration, HITL/triage, DevOps, settings/update, dogfood, MC tabs) integrated from `COPY-WORKFLOW-DRAFT.md` after HITL rewrite (version 4.8.9 pin, no autonomous pitch)
- Landing DESIGN-SYSTEM: mockup chrome rewritten from browser window (traffic lights + URL pill) to MC product header; framing invariant updated

### Changed

- Public root `README.md` storefront rewrite: Mission Kit product voice for strangers on GitHub (PolyForm Noncommercial / source-available / `sales@missionkit.io`); install and CLI keep real Agent Kit identifiers without ADR paths, private memory links, or dual-name legal essays. Maintainer naming table moved to `docs/DEVELOPMENT.md`.
- missionkit.io license copy cutover: Claude Design export synced (`landing:sync` / `landing:build`), Hostinger deploy of `dist/`, and as-served HTML verified with PolyForm Noncommercial / source-available / `sales@missionkit.io` (zero unqualified open-source claims). `docs/agentkit-landing.md` SEO section flipped from as-served-vs-target to live PolyForm wording. Public-sync allowlist/denylist unchanged (deny-link + dry-run guards pass). Public GitHub license label remains advisory until `/git-prod` HITL.
- Align Mission Kit public-compliance residuals (A–F): document that PR #698 already staged `783ca90`; flip the Crew-lexicon as-served table in `docs/agentkit-landing.md` to Design-export labels (`Engineering Manager` / `Squad ·`); disclose that the same Design sync refreshed `remote/mc/*` lexicon incidental to license copy (product SoT / display-mask ownership unchanged); record deployed `sha256` evidence; add an unqualified open-source wording assertion to `landing:build:check`. Public mirror `LICENSE` promote stays operator `/git-prod` HITL.
- Onboard domain-skills scaffold residuals A–J: closed public `agent-kit-startup/agent-kit#36` with evidence citing `d00fb50` (cross-repo `Closes` form documented in PR template + `docs/CONTRIBUTING.md`); documented instruction-only scaffold + `.cursor/skills/domain/` one-way category; added `## Relevant skills` to project-context generator and factory `.cursor/project-context.md`; HITL fallback free-text + gates table; moved domain-skills command pin to `lifecycle/l0.test.ts`; dogfood Processed provenance honesty; allowlist pin verified at 6 (CI green on staging). **Squash honesty:** original 4-phase plan landed as single squash `d00fb50` (plan file gitignored), so per-tick verdicts are reconstructed from that commit rather than per-phase SHAs.
- Landing v1–v6 CDE still-open residuals (R1–R7): regenerated evidence ledger for green Knowledge checks; corrected stale "not yet live" SoT/README prose against WP-deprecated + `agent.startupkit.com.br` 301→missionkit.io delivery truth; documented `index.html` drift / retired byte-identity (no redeploy); R14/R7 process notes; append-only Closed-by on `plan-monitor-close-landing-v1-v6-monitor-residuals-cde.md`
- Ship-5.0 npm/npx honesty residuals: go/no-go record restated as **NO-GO** until CI-green-at-tagged-SHA + gate sign-off; Release Latest / storefront rows marked POST-PUBLISH; cite drift fixed; `docs/npm-publish-checklist.md` distinguishes tree **5.0.0** from registry **4.8.9**; pack evidence at `docs/evidence/npm-pack-5.0.0-2026-08-11/npm-pack-5.0.0.json` (stdout JSON parseable after prepack stderr fix). Blank-folder `npx @5.0` dogfood remains blocked until publish
- Plan audit residuals termination: `/plan-review-triage` and continuous `/run-plan` / `/run-plan-all` paths prefer **Ack and stop** or **Fix nits only** when Still open is nits/process-only or closeout depth is already capped (max depth 1 per theme family); Write residuals must not mint unbounded `close-*` conveyors (ADR `2026-08-11_plan-audit-residuals-termination.md`). Throughput operator knobs documented under [external plan review](docs/external-plan-review.md#throughput-vs-coverage-operator-knobs). Unprocessed dogfood Broad Intake visibility is ADR `2026-08-11_dogfood-unprocessed-broad-intake-bucket.md` (not this process policy).
- Public vs dev README R2–R10 still-open residuals: restamp public-sync evidence `Source SHA` to green staging `84dbaa3` (342 allowlisted files); run `sync-public --dry-run` content denylist in the normal private CI deny-link step (pin count unchanged at 6); document private-filename content invariant beside the paid-spec path exclusion in the sync manifest; append-only A/D/F closeout corrections and a single S1 owner pointer (`close-public-ci-skip-r7-r10-still-open.plan.md`); CHANGELOG names the `DEVELOPMENT.md` private paid-spec filename generalization that unblocked denylist sync since `c41efde` (`8705144`); optional capability-inventory line-number assertion deferred (pattern scan only). Shared R14 ledger ownership unchanged.
- Deploy-agent startupkit post-merge residuals S5-S8: append-only R4 shared-owner basename correction (`plan-monitor-` prefix), historical S1-S4 honesty vs merged `fcf1de0`, allowlist counter-maintenance warnings on `sync-public` and `publish-npm` (count pin unchanged at 6), removed orphan `scripts/check-landing-body-equality.mjs`, and aligned DESIGN-SYSTEM deprecated Target line with the Current 301. Shared R14 Evidence ownership unchanged.
- Closed MC health healthcenter N2/N3 still-open residuals: restored a bounded `token:` pin on the `healthSeverityChrome` fallback return object and a positive `const HEALTH_SEVERITY_CHROME = { … };` shape anchor in `plugin-ux-validation.test.ts` (literal-scoped pin kept; unbounded regex not restored); append-only R15 corrections on the source monitor for the lost fallback coverage claim and the stale R14 hygiene note (`a9498ca` predecessor); acceptance language asserts suite success and exit 0 rather than a hard-coded test count. N1 batch ledger ownership unchanged.
- VS Code first-install residuals closeout metadata (N2/N3): source monitor heading normalized to `## Closed by residuals plan (C, E, K, J-vscode)`; acceptance wording aligned to shipped skip-if-exists (no merge path). N1 ledger ownership unchanged.
- R14 queue-end still-open monitors: durable triage / Residuals headings plus N1 Closed-by appends staged add-by-name with regenerated `docs/evidence/knowledge-classification.json` (`pnpm evidence:knowledge-classification:check` green locally). Unblocks Evidence gate for sibling residual lanes; does not close product Still open on those themes.
- Mission Control chrome citation R3/R4/R5 still-open closeout: append-only re-cite of parent `271d4d2`/PR #504 for mixed-surface lint evidence; Evidence-gate Validation and ledger-regen policy corrections; R15 bottom-up supersession readability ADR; knowledge-classification regenerated for edited monitors
- Mission Control chrome citation residuals R1-R5 closed through append-only monitor corrections: lint evidence reclassified as already recorded, assertion-message pins stabilized, shared ledger and HANDOFF Gaps ownership documented, and the supersession pointer aligned.
- Public sync slug resolution: `scripts/sync-public.mjs` warns on stderr whenever `PUBLIC_REPO_SLUG` diverges from a slug derivable from `--url`, the configured `public` remote, or `PUBLIC_REPO_URL` (not only when the URL env var wins); invalid `owner/repo` shape exits 1; `--self-test-slug` covers precedence. Docs updated in `docs/public-launch.md` and `docs/repository-boundaries.md`
- `docs/design-system.md`: drop markdown links into `.cursor/memory/` (public-deny-link guard) and remove a denylisted private client path from the upstream surface table so CI / public-sync stay green
- `seedManagedHashLedger` documents that the walk includes user-added non-kit basenames under overlay prefixes (harmless while those names stay outside the L0/pack/skill apply set)
- Docs/copy alignment to missionkit.io **Mission Kit 5** positioning under dual-name contract (ADR `2026-08-06_mission-kit-vs-agent-kit-naming`): README hero/tagline, consumer docs index/getting-started/CONTRIBUTING/claim matrix/github-about Website, `install.md` intro, public launch announcement, `project-context.md` version lane `5.0.0`, capability-inventory positioning rows; legacy `agent.startupkit.com.br` / `landing-agentkit` qualified as redirect/rollback-only. Landing canvas under `landing-missionkit/remote/` untouched.
- Consumer and maintainer documentation alignment: the README Mission Control pointer promises production constraints only; getting-started restores copy-only paste destinations, removes the duplicated maintainer three-way loop in favor of a pointer to `docs/DEVELOPMENT.md`, and keeps the consumer guide consumer-focused. `docs/DEVELOPMENT.md` describes private exclusions generically (no denylist-triggering private paid-spec filename) so private→public sync dry-run stays green after `c41efde`.
- Crew role mask SoT sync (plan `crew-role-mask-sot-sync`): glossary ADR display-mask contract updated to wire-short / display-long (`CREW_ACTOR_MASK` + `crewActorEngRole`); Eng collision withdrawn at display; team-member framework core-slot lexicon aligned (Tech Lead / DevOps / Project Manager / Developer / Product Owner); landing Mission Control fixture JSON uses wire tokens (`Eng` / `SQ`) and Current Mission agent `Tech Lead`. Landing iframe `#mc-mock-data` lexicon refreshed in residuals Phase 3 (was still Engineering Manager / Squad). Product masks unchanged (already shipped PR #662)
- Crew Monitor row redesign via Claude Design brief (plan `crew-monitor-design-brief-claude-design`): tinted initials badge returns as the kind + identity cue; separate kind glyph removed; compaction hides whole fields at breakpoints instead of mid-token ellipsis; `Eng` display split from `kind` (delivery → DevOps); plan chip has no max-width cap. Three porting deltas vs the mirrored design recorded in `.cursor/context/mission-control-design/remote/v1/ACCEPTANCE.md`. Glossary ADR amended; Mission Control visual SoR stays the repo (one-off brief ADR `2026-08-05_mission-control-design-one-off-brief`)
- Crew Monitor rows are compact and glyph-first. The kind glyph moved to the start of the row (it was mid-label, between actor and verb) and the avatar/initials box was removed entirely. The avatar shipped in #631 and #637-#639 and its removal is deliberate: initials were a lossier copy of the actor string two segments later, and the 18px box pushed the kind glyph off the left edge an operator scans down. Long profession display masks were replaced with the operator's short lexicon (`Engineering Manager` -> `Eng`, `Squad` -> `SQ`, `Scrum Master - awaiting gate` -> `PM - awaiting gate`, and so on), which retires the previously accepted actor-mask-vs-noshrink tradeoff instead of re-deciding it. (Interim compact-labels pass; design-v2 above restored long display masks while keeping short wire tokens.) Kind ids, `#hero-activity`, and the `.monitor-row*` class prefix are unchanged. ADR: `2026-07-27_crew-monitor-vs-plan-monitor-glossary`
- Delivery rows read `merged`, not `shipped`. The row is derived from a merge/squash entry that already carries its PR number and SHA, and `shipped` implied a production promote that `/git-staging` never performed. `shipped` is retired from the row wording contract's verb list; `failed` joins it for subagent runs that end in error
- Crew Monitor column stability: actor and verb segments carry a min-width floor so the metadata column starts at the same x on every short-mask row (long kit agent ids still grow past the floor rather than truncate), and the plan filename now gives up width before the mid segments
- Domain migration: canonical URLs updated to new domains (missionkit.io, dadado.dev, startupkit.rocks, agentkit.works → GitHub). Legacy domains redirect via 301 to preserve links.
- Landing source of record moved to the external design project; the design mirror is versioned so the deploy is reproducible from git alone, and the now-duplicate `assets/production/*.mp4` / `*.webm` masters are gitignored (ADR `2026-08-05_landing-external-design-source-of-record`)
- Residual closeout plans: composite squash commits trade per-tick observability for batch efficiency; post-hoc verification against the merged state is the documented delivery-truth pattern (ADR `2026-08-08_ledger-regen-policy`)
- Deploy-agent startupkit residuals R1-R8: corrected the DESIGN-SYSTEM current URL and its append-only monitor claim, documented shared ledger and HITL evidence paths, aligned the retired equality-guard wording, and added the CI allowlist counter coupling comment
- `docs/cursor-native-audit.md` inventory refreshed: plugin `3.0.0` → `5.0.0`, rules 23 → 25, commands 10 → 27, skills 7 → 9, hooks 2 events → 5. Also corrected a stale claim that CLI `init` writes `plugin.json` into target projects — no generator does

- `/plan-review-triage`: paced Write residuals for multi-path walks (wave size 2 Tasks; write-confirm collapse when operator authorizes remaining set; per-monitor plans when themes diverge)
- Relocate Mission Control icon/vector sources off repo root into local `assets/design/` (removed tracked root `.ai` files)
- Memory cite hygiene: mc-chrome-icon Closed-by C/G narrowed (circle/ellipsis intro → `ec64be5`/PR #584; `>= 1`+chip/door → `6acb2d7`/PR #592; ADR/`git-staging` §3 amended in place; ellipsis/chip/door pins and thresholds re-derived at HEAD)
- Docs-indicative A–L residuals (D–G, I, K): restore R15 Still open rows on source monitor; prompt template R14 same-commit pairing + single-pipe Audits sample; name `audits-wait-fresh` sentinel in `/plan-external-review`; HANDOFF mid-batch monitor pointer; CI registry catalog parity step
- Public CI skip R7–R10 residuals: merge-gate ADR closeout contract (`gh pr checks` / Evidence green before Gaps-none); `knowledge-classification.json` regenerated by `05f6713` so `build` is green at `6d32c57`; `PUBLIC_REPO_SLUG` honored when `PUBLIC_REPO_URL` unset (warn when both set); denylist pin uses tolerant regex; allowlist exact-count pin updated to 6 (landing body equality step)
- Public vs dev README separation: root `README.md` is consumer storefront only; maintainer dual-repo table moved to `docs/DEVELOPMENT.md`; `docs/CONTRIBUTING.md` points at Development for monorepo loops; public-sync.manifest comments document the boundary (ADR `2026-08-02_public-vs-dev-readme-separation`)
- Crew Monitor feed hygiene (residuals C/E/F + D note): drop unreachable empty-segment branch; prune inert chip wrapper CSS; harden avatar↔chip sibling pin in `plugin-ux-validation`; document latent flat-label glyph-at-end in glossary ADR
- Public sync slug SoT: `sync-public` derives `gh --repo` owner/repo from `PUBLIC_REPO_URL` (removed hardcoded `PUBLIC_REPO_SLUG` from CI); docs/ADR note push + gh redirect; allowlist pin exact count 5 + denylist quote variants + skip when `ci.yml` absent
- `/plan-external-review` command doc: §What Claude should produce aligned with prompt template (delivery truth first, finding priority, evidence mandate, forbidden filler)
- `docs-repo` skill version `0.1.0` → `0.1.1` (`registry.json` + skill frontmatter mirrors) after delivery-truth content wire
- Memory cite hygiene: `plan-monitor-mc-chrome-icon-style-consistency` Closed-by F/C/G/E corrected (exact pins retained; C→`6acb2d7`/PR #592; G→`52a1fc3`+ADR; E deferred); close-monitor R15 Closed-by for A–D
- Public CI skip guards: flip denylist (`!=` public slug) to allowlist (`== agent-kit-startup/agent-kit-dev`) on sync-public, publish-npm, and private-only build steps; ADR + public-launch / repository-boundaries / gitupdate docs; verify checklist notes Path C one-release lag
- Crew Monitor feed row: order is avatar → actor → kind glyph → verb → metadata → time; kind chip is glyph-only (no solid fill); avatar carries the kind `*-bg` tint
- Landing docs: live URL truth for `https://agent.startupkit.com.br` (Hostinger ALIAS + static subdomain); WP `/agentkit` now 301 redirects to the subdomain via the `agentkit-redirect` WordPress plugin
- Landing SEO/a11y: hero promoted to `<h1>`, `twitter:card` downgraded to `summary` until an OG asset ships, and `INVENTORY.md`/`docs/agentkit-landing.md` current URL corrected to `agent.startupkit.com.br`
- Landing SoT guard: `scripts/check-landing-body-equality.mjs` + `pnpm check:landing-body-equality` + CI step pin `index.html` `<body>` to `page-content.html` fragment

## [4.8.9] - 2026-08-01

### Fixed

- Public storefront CI: skip private-only evidence steps (`authority-graph`, `public-deny-links`, findings/hotspots/knowledge checks) when `github.repository` is `agent-kit-startup/agent-kit` so Path C mirrors of `ci.yml` do not fail on missing private scripts (v4.8.5–v4.8.8 tags retained)

## [4.8.8] - 2026-08-01

### Fixed

- Regenerate `docs/evidence/knowledge-classification.json` (`summary.totalObjectCount` 682→715) so tag CI `evidence:knowledge-classification:check` passes (v4.8.5–v4.8.7 tags retained)

## [4.8.7] - 2026-08-01

### Fixed

- Public docs index: drop relative link from `docs/README.md` to denied `docs/evidence/config-tab-write-verification.md` so `pnpm check:public-deny-links` passes on tag CI (v4.8.5/v4.8.6 tags retained)

## [4.8.6] - 2026-08-01

### Fixed

- Biome import order in `session-start.test.ts` so tag CI lint passes after the 4.8.5 typecheck unblock (v4.8.5 tag retained; do not force-move)

## [4.8.5] - 2026-08-01

### Added

- Landing page redesign & consumer copy rewrite (plan `agentkit-landing-redesign-copy`): STK design system identity, Mission Control mockup tokens, consumer feature copy, and deployment config for `agent.startupkit.com.br` (`.cursor/context/landing-agentkit/`, `docs/agentkit-landing.md`)

- Public Agent Kit landing page note (`docs/agentkit-landing.md`) pointing at live `https://startupkit.com.br/agentkit` (WP page id 3001); design inventory and HTML source under `.cursor/context/landing-agentkit/` (plan `agentkit-landing-startupkit`)
- Crew / Team Member framework (plan `crew-monitor-profession-masking`): ADRs for Team Member composition (`2026-08-01_crew-team-member-framework`), core vs specialist gap inventory (`2026-08-01_crew-core-specialist-gap-inventory`), and Crew-tab composition contract (`2026-08-01_crew-tab-composition-contract`); glossary ADR amended with default software lexicon display-mask contract (kind ids unchanged); Crew Monitor chip glosses and actor fallbacks use profession masks (Tech Lead / Scrum Master / Full-Stack Developer / Product Owner / DevOps Engineer; Squad / Engineering Manager / Platform Engineer); `crewTeam` config shape documented as contract-only in `docs/consumer-configuration.md` (not wired; heavy UI follow-up)
- Cursor update awareness (plan `cursor-update-awareness-auto-dogfood`): ADR for changelog-primary detection (`2026-08-01_cursor-update-detection-source`); CLI `agent-kit cursor-awareness --check` (opt-in `cursorUpdateCheck.*`, never apply / never Field Reports); L0 slash `/cursor-update-awareness` routes confirmed gaps via Ask → `/backlog-add` or `/dogfood`; sessionStart nudge when enabled; docs `docs/cursor-update-awareness.md`
- Consumer configuration inventory (`docs/consumer-configuration.md`): every consumer-configurable knob in one doc (session config keys, dashboard skin, install-time choices, repo profile, CLI flags and env vars) with where-defined / read-by evidence, a writable-via-tab column, and a copy-paste snippet per knob; pointer added from getting-started (plan `consumer-config-inventory-copy-crud`)
- Mission Control Config tab copy-CRUD fallback: per-fieldset Copy config.json snippet buttons (Session, Update check, Audits, Agent Personas) that build the fragment from current form values via a shared `collectMissionConfigPayload` and copy to clipboard only (no new write surface); dead-control hints (backend is claude-only; `updateApply.auto` never writable); actions bar names the manual paste path for server-down / non-loopback / read-only deploys
- Mission Control responsive grid (plan `mc-grid-responsive-ui-design-tokens`, Phase 1): mid-width 2-column overview grid (701-1023px) with row-major IA collapse, very-thin sidebar mode (max 339px) with tighter ladder values, and a fullscreen zen toggle (header enter button, floating exit, Escape restore); grid extends the locked Current mission → Flight Log → Checklist → Crew monitor IA without reopening it (ADR `2026-07-29_mc-main-tabs-order`)
- Crew Monitor row wording contract (plan `crew-monitor-wording-readability`): natural-voice verbs (`running` / `awaiting` / `done` / `parked` / `shipped`) replace robotic `· tick ·` / `· step ·` / `· handoff ·` separators; todo id / gate / progress count leads the label and the plan filename moves last; actor fallback is a short human `crew` label instead of the full plan filename; `.feed-label` renders structured spans so the low-signal plan filename ellipsises first, with the full label on a `title` tooltip (ADR `2026-07-27_crew-monitor-vs-plan-monitor-glossary` amend, `2026-07-27_mc-flight-log-panel` decision 17 amend)
- Mission Control icon design-system sweep (Phase 2): 16px / stroke-1.5 / currentColor / round caps-joins contract enforced across `spaceIconSvg` at all render sizes; four sub-stroke glyphs (radar, gear, rocket window, chip) redrawn above the legibility floor, `more-sections` dots respaced to positive clearance, header home icon door widened; legibility floor documented and pinned by a new UX test suite
- Mission Control card and empty-state unification (Phase 3): card surfaces on the overview / health / config families consolidated onto the `--mc-card-padding` / `--mc-radius-*` / `--mc-space-*` density ladder (new documented `--mc-card-padding-dense` token); denser list rows (terminals/memory) and pill badges may keep tighter radii off the 4/8/12 ladder; healthcenter severity chrome unified into one `{tone, label, token}` mapping with presence-pulse halo and fallback-hex hygiene (presentation only, check semantics unchanged); empty states scale with card density across every viewport mode; both skins verified skin-neutral
- Mission Control "busy outside the plan" live state (Phase 4): text-only busy chip on Current mission and Flight Log headers when terminals show fresh run-loop activity while the mission is not executing; derivation shares the Crew feed run-loop evidence with a 10-minute freshness window (`BUSY_OUTSIDE_PLAN_FRESH_MS`), rides the existing advice-family blue tokens on both skins, and leaves Flight Log kinds, Gaps voice, and locked labels untouched
- Mission Control UX overhaul (plan `mc-flight-log-dynamic-action-command`): dot semantics table (colored dots signal good / important / attention / neutral-idle, always paired with a label or icon) applied across all tabs, URL-hash deep-linkable tabs, and a uniform copy-only CTA pattern
- Flight Log one-command contract: every entry kind (Gaps NOW/Earlier, operator Warnings, quiet open-triage) renders one dynamically-labeled action button (`Copy fix prompt` / `Copy recovery prompt` / `Copy follow-up prompt` / `Copy triage command`); Gaps/Warnings compose prompt + path, quiet open-triage copies `/plan-review-triage <path>` only (ADR `2026-07-27_mc-flight-log-panel` decisions 11/13)
- Mission Control tab redesigns: Config grid form with Save pinned on top; Memory live recent-errors panel with green/red icon panels and error-o-meter KPIs from `.cursor/memory/errors/`; Git promotion flow lanes + readable commit graph + staging-hygiene hints; Health vitals diagnosis dashboard with per-problem Copy fix prompt CTAs; Commands / Skills / Agents card grids with copy-only CRUD CTAs and registry-driven lock badges; Crew Monitor timestamped feed with agent initials + action; Plans v2 actionable rows with live progress bar from frontmatter to-do counts; Processes live narrated list via deterministic `describeProcess` heuristics (no LLM; accepted design for local dashboard)
- Design evidence: nine catalogued UX prints under `.cursor/context/mc-ux-prints/` with per-print analysis and per-tab issue inventory
- `/dogfood` slash command ships as an L0 artifact (`packages/cli/src/lifecycle/l0.ts` + Port B install table), closing the packaging gap that left consumers without the command file (EXT-201)
- `.cursor/context/config.example.json` documents the advisory `dogfood.factoryRoot` key referenced by the `/dogfood` cross-repo bridge (EXT-208)
- `/dogfood` slash command for filing private dogfood notes into factory `dogfood/` or consumer `.cursor/dogfood/`, with optional public-issue HITL path (never auto-creates issues or Field Reports)
- Factory self-consumer local apply loop: `agent-kit update --seed-overlay` seeds the managed-hash ledger on first update; docs in `docs/CONTRIBUTING.md`, `docs/bootstrap.md`, and `docs/getting-started.md`
- ADRs for dogfood factory/consumer lanes, ingest contract, and factory-as-pseudo-consumer local apply loop

### Fixed

- Landing G/H closeout (`close-queue-end-t-r-landing-residuals`): annotate curated PNG byte-identical copies in INVENTORY; reconcile COPY.md CTA hierarchy to shipped GitHub-primary buttons; R15 Closed-by on T/R + landing monitors
- Landing A–E (`close-queue-end-t-r-landing-residuals`): publish page 3001 as Custom HTML (wpautop brs cleared); WCAG AA contrast tokens (`--blue-cta` / `--blue-pill` / secondary muted); `:focus-visible` on `.ak-btn`; demote landing hero to `h2`; document page excerpt vs theme meta description
- U4 terminal snapshot (`close-queue-end-t-r-landing-residuals`): trim partial first body line on windowed over-cap path; document 4KB head-meta contract (U5 note)
- U2/U3 test hygiene (`close-queue-end-t-r-landing-residuals`): ENOENT fallback spawn test emits `close` after `error` so the settled guard is exercised; remove tautological actor-mask length pins from `plugin-ux-validation.test.ts`
- U1 / T6 honesty (`close-queue-end-t-r-landing-residuals`): live `agent-kit cursor-awareness --check --json` recorded under `docs/evidence/runtime/cursor-awareness-u1-2026-08-01/`; append-only T6 Closed-by correction on `plan-monitor-close-two-monitor-still-open-residuals.md`; R14 stage of mid-batch T/R + landing plan monitors with `_index.md`
- Residuals T1–T8 + R1/R2/R4/R5/R7 (`close-queue-end-two-monitor-t-r-residuals`): Positioning inventory counts 25/89; cursor-awareness stamp-guard reachability test + one-shot advise/stamp docs; sessionStart changelog-ahead / single-fallback hook tests; terminal snapshot head+tail window via `TERMINAL_HEAD_META_BYTES`; Crew actor-mask noshrink acceptance + Squad outside core slots; composition ADR `registry/schemas/` deferral; R14 monitor+_index same-commit staging; `update.test.ts` timeout 15s under parallel load
- Residuals A–E + R1–R8 (`close-two-monitor-still-open-residuals`): Biome format on `plugin-ux-validation.test.ts`; terminal head-meta + tail-body (`dashboard/lib/terminal-snapshot.mjs`) so over-cap files keep pid/cwd/exit; restore `updateApply.auto` silent L0 overwrite risk copy; dogfood monitor Closed-by count 660→682; glossary ADR plan-segment wording; Cursor changelog extract anchors to release labels + plausibility bound (stops `49.511` stamp poison); sessionStart nudge gated on `changelog-ahead`; spawn timeout above fetch + double-fallback guard; capability-inventory 27/18 counts; conveyor reverse pointers; staging R14 reinforce; network closeout expectation doc
- Knowledge ledger CHANGELOG object count matches `summary.totalObjectCount` (682) in `docs/evidence/knowledge-classification.json` (EXT-210; refreshed after queue-end monitor land)
- `DOGFOOD_INBOX_HINT` resolution documented: hint stays unconditional because `/dogfood` ships as L0 (EXT-201); no lane-conditional guard required (EXT-212)
- Crew Monitor tooltips use pre-truncation `labelFull` (plan filename restored on `handoff` / `agent_step` titles); plan segment marked from `refs.plan`; feed separators include spaces for readable row copy; quiet open-triage copy drops the duplicated path line; Activity tab stays on plain `.activity-label` (residuals plan Phase 1)
- Mission Control grid residuals: fullscreen exit clears top-tabs; layered Escape dismisses menus before exiting zen; header transport consumes `healthSeverityChrome` (degraded stays orange); terminal lastOutput tail-slices capped files; very-thin sidebar lets Crew feed actor/verb ellipsis; legibility-floor pins raised (residuals plan Phase 2)
- Consumer configuration inventory adds an `implemented?` column; Config tab gains copy-only snippets for never-writable `updateApply.auto` / `dogfood.factoryRoot` (allowlist unchanged); clipboard-failure toast truncates long snippets; durable write-path matrix at `docs/evidence/config-tab-write-verification.md` (residuals plan Phase 3)
- Knowledge classification fixture lane: generate and check both use `--handoff-fixture`; artifact stamps fixture path; `update.test.ts` fixture imports `KIT_VERSION`; npm publish checklist requires `sync-cli-dashboard.mjs` before Path C promote; five queue-end monitors carry `## Closed by residuals plan` (residuals plan Phase 4)
- Risk-hotspot scorer is a pure function of committed ledgers: churn derives from `delivery-reconciliation.json` rows only (no live `git diff` on frozen SHAs), so `docs/evidence/codebase-risk-hotspots.json` reproduces in shallow CI clones (EXT-203)
- Knowledge classification corpus is git-index (tracked) files only; gitignored `.cursor/plans/**` no longer leaks into `docs/evidence/knowledge-classification.json`; HANDOFF-listed gitignored plans are reported as `missingPlans`; the `--check` staleness comparison normalizes commit provenance so the artifact is no longer stale-by-construction after any commit (EXT-203)
- `agent-kit update` preserves `installedAt` when no version change occurs and `update.test.ts` asserts the preserved value (ADR factory-pseudo-consumer decision 4, EXT-205)
- CHANGELOG hotspot counts match the committed artifact tally (90 pending:audit-risk-hotspots, deferred:census 1820, 91 reviewed) (EXT-204)
- `dogfood-command-pseudo-consumer.plan.md` marks `phase3-fix-personalization-preserve` completed, matching the shipped personalization preserve fix (EXT-206)
- `agent-kit update` preserves `manifest.personalization` and `overrides` instead of dropping them during no-op L0 syncs
- `sessionStart` dogfood inbox hint now recognizes both factory `dogfood/` and consumer `.cursor/dogfood/` unprocessed files and mentions `/dogfood`
- Public storefront: add sync-allowed `docs/five-layer-claim-matrix.md` and `pnpm check:public-deny-links` to prevent README→denied-path regressions
- Capability inventory: positioning table row count 87→89; CHANGELOG no longer claims every cell is verbatim
- Authority graph: registry publicationRoute is public-PR Phase B SoT, not private sync-public (AUDIT-004)
- Public sync: replace remaining `forEach` with `for...of` so `biome check scripts/sync-public.mjs` is clean (AUDIT-006)
- Knowledge classification focused tests: assert current HANDOFF active/parked counts and archive storefront path (AUDIT-003)
- Evidence ledgers: `batchId` is the full `contentHash` (no scheme-prefix truncation); disposition rows de-duped; hotspot/findings coverage counts sum to unique batches
- Evidence scripts: `evidence:codebase-findings:check` and `evidence:risk-hotspots:check` no longer regenerate ledgers (prevents wiping consolidated hotspot reviews; AUDIT-001)
- Install/docs Path C honesty: consumer guidance names the published floor (`4.8.2` onward) instead of relative "until that publish" hedges; Port B registry fetch prefers Port A and requires Ask before alternate URLs (RC-001, INSTALL_MD_MISSING_VALIDATION)
- Drift/capability inventories: replace stale ahead-count and closed surface-census claims with lane-qualified freshness metadata (RC-003, RC-006)
- Public sync: exclude `docs/evidence/**` from the allowlist and hard-prohibit it so generated ledgers no longer trip the denylist (closes SYNC_DENYLIST_EVIDENCE)
- Public sync: reject path traversal / escaping symlinks, allowlist GitHub remotes only, and redact tokens in sync errors (closes SYNC_PUBLIC_* / PUBLIC_SYNC_MANIFEST_* hotspot findings)
- CLI: `agent-kit --version` reports package version via citty `meta.version` (closes CLI_VERSION_FLAG)
- Mission Control: soft wall-clock budget skips optional collectors so `dashboard-data.mjs` fails soft under load (closes MC_DASHBOARD_DATA_SLOW)
- Git pre-push: refuse unsafe remote ref names and warn that `--no-verify` skips tag immutability (closes GIT_HOOKS_*)
- Authority graph: CLI dashboard copy is a generated output (not a writable mirror); CI runs `evidence:authority-graph:check` and refuses a tracked `packages/cli/dashboard/`
- npm storefront README: `packages/cli/README.md` ships in the packed tarball; `scripts/verify-cli-dashboard-pack.mjs` asserts non-empty `package/README.md` (closes PLUGIN_README_ABSENT for the CLI package)
- Queue consolidate helper: `--rewrite-queue` validates/normalizes `--outcomes` (including multiline) before any HANDOFF write and applies Plan/Mode/queue/cursor/status/outcomes as one atomic temp+replace rewrite (closes QUEUE_REWRITE_NONATOMIC)
- Audit launcher sessions: names are `agent-kit-audit-<ws8>-<pid>` with an 8-hex workspace token; cap/warn/reap only count or dispose strict workspace-owned sessions (closes AUDIT_SESSION_UNSCOPED); macOS Terminal spawn writes a temp runner instead of embedding shell_cmd in AppleScript

### Added

- Five-layer README claim matrix: `docs/evidence/five-layer-claim-matrix.md` classifies prompt/HITL, context/memory, safeguards, iterative review, and workflow coordination as shipped core, optional pack, planned, or unsupported with lane-qualified evidence
- Independent final audit matrix: `docs/evidence/independent-final-audit.json` plus operator `docs/evidence/release-gate-checklist.md` (BIGFIX Phase 10)
- Cross-repo parity matrix: `docs/evidence/cross-repo-parity.json` records private/public/npm/release/registry/Marketplace lane verdicts and clean-room evidence (BIGFIX Phase 9)
- Guidance claim matrix and stale-claim gate: `docs/evidence/guidance-claim-matrix.md` plus `scripts/check-guidance-stale-claims.mjs` (blocks revived Path C / drift hedges)
- Memory index gate: `scripts/validate-memory-index.mjs` requires every `decisions/` and `errors/` file to be linked from `_index.md`; supersession Status applied for BIGFIX proposal links (`docs/evidence/memory-adr-reconciliation.md`)
- Plan review audit `plan-review-repo-wide-evidence-functionality-bigfix`: Phase 5 consolidation verified against the committed artifact (90 pending:audit-risk-hotspots, deferred:census 1820, zero-unassigned partition, ownership map intact)
- Finding-to-remediation ownership map: all 64 ledger findings (6 inherited + 58 hotspot) carry `ownerRemediation` Phase 6 owners (`fix-confirmed-orchestration-defects`, `fix-package-storefront`, `remediate-code-findings`, docs rebuilds, or `none-required`); `CLI_VERSION_FLAG` restored into inheritedFindings from runtime evidence
- Hotspot audit evidence (tick 5 / complete): 90 risk hotspots pending:audit-risk-hotspots; coverage 91 reviewed batches (58 newFindings preserved); deferred:census 1820
- Hotspot audit evidence (tick 4): findings ledger to 58 newFindings / 81 reviewed batches; hotspot set 80 reviewed + 10 pending (deferred:census 1820)
- Hotspot audit evidence (tick 3): expands findings ledger to 46 newFindings / 56 reviewed batches; hotspot set now 55 reviewed + 35 pending (deferred:census 1820); dispositions reconciled by contentHash
- Hotspot audit evidence (tick 2): expands `docs/evidence/codebase-findings.json` with nine additional findings (AppleScript/tmux session issues in plan-external-review, git-hooks bypass/injection, sync-public path traversal and command exec, manifest inclusion bypass); coverage 31 reviewed batches; hotspot dispositions reconciled by contentHash (60 pending, deferred:census 1820)
- Hotspot audit evidence (tick 1): `docs/evidence/codebase-findings.json` adds seven findings from the top risk batches (high: plan-external-review background launch sanitization; medium: audit session lifecycle, install.md registry validation, shell-guard `ALLOW_MAIN_PUSH` bypass breadth; plus positives for resolve.ts and the risk scorer); `docs/evidence/codebase-risk-hotspots.json` marks five hotspot batches reviewed (85 remain pending)
- Deterministic codebase risk-hotspot scorer: `scripts/score-codebase-risk-surface.mjs` ranks unique content batches from authority criticality, missing tests, publication route, inherited findings, security path globs, and delivery churn; emits `docs/evidence/codebase-risk-hotspots.json` (top-15 per domain + global top; non-hotspots `deferred:census`); `pnpm evidence:risk-hotspots` / `:check`; ADR `2026-07-30_bigfix-phase5-risk-hotspots-not-census`
- ADR `2026-07-30_evidence-policy-lane-qualified-hierarchy`: lane-qualified evidence classes, conflict hierarchies, anti-circularity and supersession rules validated against the three BIGFIX ledger fixtures
- Authority graph generator: `docs/evidence/authority-graph.json` maps 15 artifact families from authority through generators, mirrors, consumers, and publication routes; validates zero cycles, zero undeclared multiple authorities; generator `scripts/generate-authority-graph.mjs` with `pnpm evidence:authority-graph` and focused tests
- Runtime evidence for Phase 3 CLI/install packaging audit: `docs/evidence/runtime/audit-cli-install-packaging-2026-07-30/` (matrix, command logs, three code-confirmed findings: broken `--version`, public-sync denylist hits in evidence ledgers, missing plugin README)
- Runtime evidence for Phase 3 orchestration audit: `docs/evidence/runtime/audit-orchestration-runtime-2026-07-30/` (behavior matrix, failure injection, 59 + 233 focused tests, and findings for non-atomic multiline queue rewrite, unscoped audit sessions, and slow Mission Control data generation)
- Delivery reconciliation artifact: `docs/evidence/delivery-reconciliation.json` classifies eight cross-lane states, eight contradicted claims, and eight remediation items against frozen file, history, artifact, authority, and runtime evidence
- Deterministic knowledge classification ledger: `docs/evidence/knowledge-classification.json` covers 682 plans, memory, ADR, monitor, context, project-context, and index-row objects with zero unclassified; generate and check share the `--handoff-fixture` lane and stamp the real handoff input path (EXT-211); the census corpus is git-index (tracked) files only, so the artifact is reproducible in a clean clone; separates epistemic labels from HANDOFF active/backlog/parked state and records reproducible working-tree freshness identities
- Audit launcher post-spawn progress gate: after an autonomous background spawn, `plan-external-review.sh` samples PTY scrollback (tmux `capture-pane`, screen `hardcopy` with an explicit window target) for a grace window (`AGENT_KIT_AUDIT_PROGRESS_TIMEOUT`, default 60s, `0` disables) before entering the monitor wait; a silent PTY is reported as a failed launch, disposes only the session it spawned, prints the paste fallback, and soft-fails instead of burning the full `--wait-timeout`; channels without a scrollback API degrade to advisory
- Audit session cap and dispose policy: the launcher counts detached `agent-kit-audit-*` sessions before spawning, warns at `AGENT_KIT_AUDIT_SESSION_WARN` (default 5) and refuses to spawn at `AGENT_KIT_AUDIT_SESSION_CAP` (default 20); reaping is opt-in (`--reap-audit-sessions` / `AGENT_KIT_AUDIT_REAP`), covers detached kit-owned sessions past `AGENT_KIT_AUDIT_REAP_MIN_AGE` (default 3600s) only, never touches attached sessions, and previews under `--dry-run`
- ADR `2026-07-30_audits-pty-progress-gate-zombie-policy`: PTY progress gate, zombie session lifecycle, and exit 3 as timeout-only; follow-on to wait-freshness and headless-terminal honesty
- `docs/capability-inventory.md`: per-capability catalog of every shipped surface (25 slash commands, 25 rules, 13 named subagents, 9 skills, 5 Cursor-native hooks, 3 Git hooks, 17 CLI commands plus 5 subsystems, 12 Mission Control sections, 7 registry packs, 3 personas, root and kit scripts, templates), with counts verified against the filesystem; inventory only, no positioning prose
- README: demo YouTube link at the top (after H1) for the public storefront and private factory README
- Docs-contract test pinning staging lint-evidence clause across git-staging / run-plan / gitupdate; ADR for dashboard-CSS `none applicable` + plugin-ux-validation coverage
- `agent-kit doctor` / hooks-health: soft advisory when versioned `git-hooks/*` differs from or is missing under `.git/hooks/*` (install remains operator `cp`; see `git-hooks/README.md`); does not flip hooks status alone
- Consumer L0 overlay: managed-content hash ledger (`.cursor/agent-kit.managed-hashes.json`) preserves customized agents/skills/commands on update while unedited kit files still refresh; ADR `2026-07-29_consumer-l0-overlay-agents-optional`
- Shell-guard R3: documentation and `agent-kit doctor` warning when `ALLOW_MAIN_PUSH=1` is session-exported (disables main-push protection for all agent Shell commands until unset)

### Changed

- README / CLI storefront: five-layer production-agent positioning with explicit non-claims (no autonomous self-improvement, no general graph runtime, no hosted control plane); Mission Control called out as a local workspace cockpit; `packages/cli/README.md` clarifies HITL operating-layer install scope
- Audits exit-code honesty in L0 and docs: `/run-plan`, `/run-plan-all`, `/plan-external-review`, and `docs/external-plan-review.md` state that exit `3` is timeout-only, that a monitor appearing later (or from a different arm or queue position) never upgrades it to success, and that exit `4` now also covers a silent-PTY early abort and a session-cap refusal
- `docs/capability-inventory.md`: positioning-surface table recording every identity-bearing string with its real line number, current text (quoted literally where short; elided or paraphrased for long blocks), and publication route (`allowlist-synced`, `public-repo-PR-only`, or `private`), each route citing the deciding `scripts/public-sync.manifest` rule; confirms `_legacy/**` is allowlist-synced, so its stale descriptions ship today, while `registry/**` is excluded and routes through a public-repo PR
- `docs/capability-inventory.md`: themed delta section narrating what shipped since the 4.4.0 anchor across 11 themes (Mission Control, multi-plan queue orchestration, autonomous external review, backlog CRUD, agent personas, quota hard-stop contract, `/hotfix`, consumer autoupdate check, Path C packaging, repository readiness, consumer overlay protection)
- CHANGELOG `[4.8.0]`: re-file entries that were Added in substance (Flight Log panel, opt-in LAN broadcast, audit launcher wait/freshness flags, related ADRs) out of `### Fixed` into `### Added`; entries moved verbatim
- Staging-ready lint gate: `/run-plan` documents dashboard-CSS `none applicable` + plugin-ux-validation clause (parity with `/git-staging`); `autogit/gitupdate.md` no longer lists `dashboard/` as Biome/ESLint scope (`dashboard.html` is outside Biome)
- Handoff template + plan-handoff rule: Flight Log Gaps-voice writer guidance Live → NOW (matches shipped UI); quiet Flight Log placeholder NOW + `aria-label="No Gaps now"` pinned in plugin-ux-validation; ADR `2026-07-27_mc-flight-log-panel` Earlier `:hover` muted / `:focus-visible` full kind token
- Docs: `agent-kit-manifest` lists three `.cursor/` kit files (adds `agent-kit.managed-hashes.json` with commit recommendation); `layers-spec` scopes the golden rule to agents/skills/commands overlay trees (rules still clobber); `migrate-consumer` notes committing the ledger
- Mission Control Healthcenter: agents check `autofix: null` (No Autofix mapped) because `ok` is constant-true; failDetail marked intentionally unreachable
- Dogfood / local `agent-kit` (PATH link to `packages/cli/dist`): after the guard-shell `ALLOW_MAIN_PUSH` fix, run `pnpm --filter @dadado/agent-kit-cli build` so the resolved binary honors the env gate; `packages/cli/dist` is gitignored, so the rebuilt bin ships to other machines only on the next npm publish / promote
- Mission Control Doctor Agents check: L0-optional (empty `.cursor/agents/` is not a hard fail; check id `agents` retained)
- Mission Control Flight Log: current Gaps card label **Live** → **NOW** (Earlier / All clear unchanged; header SSE `#statusLabel` Live unchanged); ADR amend `2026-07-27_mc-flight-log-panel.md`
- Mission Control Flight Log: Earlier `:hover` stays muted `color-mix`; `:focus-visible` uses full kind token for keyboard contrast; base ring uses `--border-active`
- Mission Control Flight Log UX pins: NOW hover `border-color` per kind, Earlier hover `color-mix`, whitespace-tolerant `--accent` anti-regression
- Mission Control Flight Log: behavioural `new Function` tests for quiet-gate helpers (`isFlightLogQuiet` / `resolveFlightLogCurrent` and siblings)
- Close triage batch residuals: Closed-by appends on flight-log hover, close-audit, and git-prod-promote monitors (R14/R15); plan `close-triage-batch-residuals` exhausted
- Docs: layers-spec / agent-kit-manifest / migrate-consumer / bootstrap describe overlay protect without blanket `agents/**` globs

### Fixed

- Consumer overlay tests: pack-installed agent (clean-code → `cleancode-refactor`) customize then reinstall asserts `preserved-customized`; L0 user-agent check restated as non-membership evidence
- Consumer overlay: ledger-absent first `update` no longer clobbers customized kit-owned agents/skills/commands; compare local content to known shipped hashes (Option A) so unedited kit files still refresh and seed the managed-hash ledger
- Docs-contract staging lint-evidence ADR pin: `existsSync` skip when `.cursor/memory/**` is absent so public mirror CI does not ENOENT after `v*` sync
- Guard shell tests: `afterEach` uses `delete process.env.ALLOW_MAIN_PUSH` (not `= undefined`); explicit deny asserts for unset and `ALLOW_MAIN_PUSH=0`; thin-adapter ADR amend documents authorized `/git-prod` env exception
- Guard shell: narrow `ALLOW_MAIN_PUSH=1` to documented `/git-prod` forms (`git push <remote> main` / `HEAD:main`); still deny `--force` / `-f` / `--force-with-lease` / `--no-verify` / `prod` / `master` / `--all` / `--tags` (and force refspecs) even when the env is set; bare push without env stays denied
- Guard shell: honor `ALLOW_MAIN_PUSH=1` (inline before env strip, or process env) so authorized `/git-prod` `git push origin main` is allowed; bare pushes stay denied (parity with `git-hooks/pre-push`)
- Guard shell: strip all quote characters in push refspec normalization so prefixed/embedded forms (`+'main'`, `ma'in'`, …) deny like surrounding quotes; non-regression allows for staging/mainline hold
- Guard shell: strip backslashes in push refspec normalization so shell-collapse forms (`\main`, `ma\in`, `mai\n`) deny like quotes; staging/mainline-like branches still allow
- `git-hooks/pre-push`: block force-update/delete of `refs/tags/v*` unless `ALLOW_TAG_FORCE=1` (new tag creates still allowed; aligns with gitupdate §9.5)
- Close queue-end five-monitor residuals batch: queue-end triage Write residuals closed remaining items from five mid-batch monitors (PRs #519–#529) without emptying Still open tables per R15 hygiene; ready for promote
- Close queue-end BIGFIX five-layer residuals: nine to-dos shipped as five direct commits on `staging` rather than through PR-per-phase; PR-per-phase remains the intended delivery contract and this deviation is documented for the parent plan

## [4.8.4] - 2026-07-29

### Fixed

- Public storefront tag CI: skip `sync-public` and `publish-npm` when `github.repository` is `agent-kit-startup/agent-kit` so mirrored workflows do not fail on missing private-only secrets
- Mission Control Flight Log: hover/focus border+outline follow typed kind palette tokens (ok green, advice/prompt blue, residual yellow, warning orange); Earlier stays muted; remove unset `--accent` yellow double ring

### Changed

- Mission Control Health (More → Health): Healthcenter UI for the same seven checks with live severity, expand/detail, and copy-only Autofix CTAs on both Interface Skins; snapshot error distinct from per-check fail
- Mission Control chrome icons: align `spaceIconSvg` shell to refresh/`nowMetaIconSvg` (stroke 1.5); redraw Home house as one coherent glyph; add Skins palette affordance on More menu group label; leave logo assets untouched
- Mission Control: main nav, mobile stack, and desktop 2x2 grid order is Current mission → Flight Log → Checklist → Crew Monitor (first nav label matches Current mission)
- Docs: public-launch + repository-boundaries state mirror skip and private-only `PUBLIC_REPO_TOKEN`; verify checklist for next public `v*` tag

## [4.8.3] - 2026-07-29

### Fixed

- Guard shell: strip surrounding quotes in push refspec normalize so `git push origin 'main'` and `"+main"` deny
- Biome format: compact quiet-cap / classifier parity asserts in `plugin-ux-validation.test.ts` after PR #496
- Flight Log quiet-cap: drop hardcoded fallback `5`; use SoT field only (missing → 0) and widen UX assertion (residual E)
- Flight Log classifier parity: scope shared-literal asserts to `classifyFlightLogMessageKind` / `flightLogMessageKind` bodies so `normalizeHandoffGaps` copies cannot satisfy them (residual F)
- Secrets scan: mask `json-secret-kv` (`"apiKey": "…"`) values in excerpts the same way as env assignments
- Guard shell: normalize push refspecs (`+` / `refs/heads/`) before protected-branch deny so `git push origin +main` and `refs/heads/main` are blocked
- Flight Log: shared `isFlightLogQuiet(d)` / `resolveFlightLogCurrent(d)` so fingerprint and renderer agree when Plan is none and Gaps come from handoff fallback
- Biome format: split two statements on one line in `plugin-ux-validation.test.ts` (unblocks `pnpm lint` / tag CI)
- Session-start hook: tests for readiness parsing + HANDOFF excerpt assembly (`buildSessionStartAdditionalContext`)
- `/git-prod` pre-tag gate requires `pnpm typecheck` + `pnpm test`; §12.5 documents post-tag `main` exception, scoped Path C smoke, and npm-publish-checklist gains durable cross-lens matrix + partial-row convention
- Doctor hooks health: adapters must exist, be executable, and CLI must resolve; guard shell covers `HEAD --` / `checkout .` / bare push on protected branch; secrets scan masks excerpts (hook omits raw spans); hand-install chmod +x in install.md + bootstrap
- Broad Intake Write-residuals invariant pinned in external-reports doc contract; Flight Log classifier parity covers all shared regex groups; classify pre-truncation (F4)
- Flight Log quiet open-triages: gate `flightLogFingerprint` on quiet Gaps+Warnings; derive cap/kind from SoT; build quiet lane from external reports (not starved attention)
- `TRIAGE_HEADING_RE` / `isReportTriaged`: match only durable headings (`Triage note` / `Follow-up plan` / `Residuals plan`); stop treating tick headings that name `triage-*` to-do ids as triaged (shared SoT in `dashboard/lib/triage-heading.mjs` + CLI parity)
- Path C Mission Control on macOS: escape `@` / `$` in Perl detach-start paths so `node_modules/@dadado/agent-kit-cli/dashboard/serve.mjs` is not stripped by array interpolation (`escapePerlDoubleQuoted`)
- Public sync content guard: avoid denylist/secret-pattern false positives in CLI test fixtures (`field-report-prompts` path; split GitHub PAT sample) so `sync-public` can advance the storefront after npm 4.8.2
- Public sync push protection: split Stripe live-key sample in `secrets-scan.test.ts` so GitHub secret scanning does not reject the sync PR branch

### Changed

- Close audit residuals A–E (`close-audit-residuals-ae`): staging lint-evidence process (#499); quoted push deny (#498); C deferred (quiet helpers still in `dashboard.html`); D–E accepted on monitor Closed-by; monitor + `_index` staged add-by-name (R14)
- `/git-staging` + `autogit/gitupdate.md`: staging-ready requires recorded lint command + result (not the contract string alone); GitHub PRs must use `--base staging`
- Memory Audits index: document curated (not exhaustive) policy for `_index.md` plan-monitor rows (ADR R14/R15 §3); stage five-monitor audit with index row (R14)

## [4.8.2] - 2026-07-29

### Fixed

- CLI typecheck: narrow citty `args` to string for `guard`/`hook`/`validate` subcommands; loosen `readStdinJson` generic so `SessionStartPayload` typechecks (unblocks tag CI after hooks CLI adapters landed on `v4.8.1`)

## [4.8.1] - 2026-07-29

### Added

- CLI invariants + thin Cursor hooks: `agent-kit hook session-start|pre-compact`, `guard shell|prompt`, `monitors --untriaged --json`, `validate handoff|plan|after-edit`; `doctor` reports `hooks: active|degraded`; deny-list for destructive git / push-main (ADR `2026-07-29_cli-invariants-thin-hook-adapters.md`)

### Changed

- Path C publish harden: allowlist `scripts/sync-cli-dashboard.mjs` + `scripts/verify-cli-dashboard-pack.mjs` for public sync; turbo `globalDependencies` includes `dashboard/**`; tag CI + `prepublishOnly` run pack verify; CLI package.json script refs guarded in public-sync manifest test
- `/git-prod` routine: four-manifest SemVer bump at close-release; immutable `v*` tag retry (no force-move); Step 12.5 requires public sync PR **merged** (not CI-green alone)
- Native hooks: Node thin adapters under `.cursor/hooks/agent/*.sh` (no `python3` for session/preCompact); drop unwired `pre-edit`/`post-edit` scripts; docs honesty on VS Code/Windsurf parity
- Mission Control Flight Log: when Gaps and Warnings are empty, surface bounded untriaged external-review rows (per-row Copy triage / path only); keep All clear when truly clear; no Review all / Resolve all on the card (ADR `2026-07-27_mc-flight-log-panel.md`)
- `/plan-review-triage` Write residuals: required Broad Intake (same buckets/labels as `/backlog-add`) before propose + write-confirm; batch uniform path uses one intake + one combined backlog plan (ADR `2026-07-28_triage-write-residuals-via-backlog.md`)
- Mission Control Flight Log: typed notification chrome (kind → palette tokens); broaden `normalizeHandoffGaps` so `none.` / empty OK placeholders do not render as yellow Live Gaps; writer guidance + ADR amend `2026-07-27_mc-flight-log-panel.md`
- Flight Log OK normalize: case-insensitive `none.` / `N/A` prefixes; widen OK separators `(;/)`; muted Earlier `ok`/`warning` CSS; parity + CSS-rule pins (ADR amend)
- Plan-monitor staging hygiene: intentional monitors add-by-name (prefer separate docs commit); residuals executors append Closed-by only (ADR `2026-07-29_plan-monitor-staging-hygiene-r14-r15.md`)

### Fixed

- Path C broadcast hermetic test: assert exact injected `start-broadcast.mjs` path (parity with `start.mjs` sibling)
- CLI lint: Biome format on `packages/cli/src/dashboard/guards.test.ts` (unblocks CI Lint inherited from multi-workspace isolation)
- Path C discovery tests: hermetic `moduleUrl`/tmpdir fixtures so CI Test before Build does not depend on gitignored `packages/cli/dashboard/`; restored missing-asset null cases
- Mission Control `/dashboard` from a consumer workspace: snapshot `MISSION_CONTROL_REPO_ROOT` (plans/HANDOFF/git) while serving UI from the kit host; CLI discovers kit via env, sibling `../agent-kit`, or bundled package assets (Path C)

### Changed

- `turbo.json` build outputs include `dashboard/**` so cache hits restore the Path C sync copy
- Docs: CONTRIBUTING / repository-boundaries / npm-publish-checklist note that the CLI pack includes `dashboard/**` after Path C publish (not claimed for current npm `4.8.0`); pack verify script `scripts/verify-cli-dashboard-pack.mjs` (version bump remains `/git-prod`)
- Public positioning: README / getting-started / install.md / L0 `/dashboard` tell the truth that L0 does not copy `dashboard/` into the app; Path C ships the panel with the CLI after the next publish (not claimed for npm `4.8.0`)
- Personal-local-only success criteria amended for Path C; snapshot-root ADR notes CLI package as allowed kit host
- `/dashboard` / `agent-kit dashboard`: verify `system.repoRoot` before reuse; do not assume `:3333`; document kit discovery (`MISSION_CONTROL_KIT_ROOT` / `AGENT_KIT_HOME` / sibling / bundled); L0 command rewritten as start.mjs-first quick path (no cross-workspace kill)

### Added

- Mission Control Path C packaging: `@dadado/agent-kit-cli` publishes `dashboard/**` (build/`prepack` sync from repo-root SoT); `agent-kit dashboard` / `dashboard-broadcast` resolve bundled `start.mjs` when cwd/env/sibling lack a kit host (ADR `2026-07-28_mission-control-ship-dashboard-with-cli.md`)
- Mission Control multi-workspace isolation: stable listen port per `MISSION_CONTROL_REPO_ROOT` (hash in `3333–3588`); concurrent instances; never kill another workspace's listener; `system.port` + header workspace basename
- `scripts/verify-cli-dashboard-pack.mjs`: blank-folder / `npm pack` acceptance for Path C dashboard assets (no live npm tag required)

## [4.8.0] - 2026-07-28

### Fixed

- CLI lint: Biome format on `external-review.ts` headless args and non-null assertion in cadence batch test (unblocks tag CI `publish-npm` / `sync-public`)
- Version parity: bump `.cursor/agent-kit.json` and `.cursor-plugin/plugin.json` to 4.8.0 (L0 inventory test)

### Changed

- Mission Control Current mission: operator-friendly Mode labels (`auto mode`, `run all (batch auto mode)`, `human-in-the-loop (manual)`; STOPPED cues preserved) and looping Mode meta icon while executing (display-only; HANDOFF Mode tokens unchanged)
- Mission Control Flight Log: wipe `.cursor/context/flight-log.json` Earlier history on flight boundary (new plan / queue start / Plan none); keep within-flight cap 15; Gaps natural-voice guidance (handoff template + L0); softer idle/support/warning chrome (**Quota pause** / **Heads up**); ADR amend `2026-07-27_mc-flight-log-panel.md`
- Mission Control Checklist: display order is role-priority (`executing` → `next_up` → `queued` → `completed_in_queue` → others), not approved-queue index; ADR amend `2026-07-26_cockpit-run-plan-all-queue-awareness.md`
- Mission Control Crew Monitor: `MONITOR_FEED_CAP` single source of truth in `semantic-model.mjs`, exposed as `missionControl.monitorFeedCap` (dashboard.html no longer duplicates the literal)
- CLI: NodeNext sibling type shim `dashboard/lib/semantic-model.d.mts` so `tsc --noEmit -p packages/cli` accepts the orchestrator test `.mjs` import
- Plan audits launcher: remove dead `launch_visible_terminal()` alias (`launch_background_terminal` remains)
- Plan audits autonomous arm: prefer inspectable background/headless PTY (tmux/screen, then macOS Terminal without `activate`) instead of OS Terminal focus; `--focus-terminal` / `AGENT_KIT_AUDIT_FOCUS_TERMINAL=1` rollback; honesty ban on silent agent-shell `claude -p` unchanged (`2026-07-28_audits-headless-terminal-honesty.md`)
- `/plan-review-triage` Write residuals plan: enqueue via `/backlog-add` contract in-session (write-confirm Ask → plan file + HANDOFF Backlog; no Gate B / clipboard `/start-project` happy path); batch uniform Write residuals may enqueue one combined plan (`2026-07-28_triage-write-residuals-via-backlog.md`)
- Mission Control Flight Log: clipboard icon (replaces PTT radio); operator labels **Live** / **Earlier** (not Current/Past Gaps); operator Warnings lane (API/usage limit, orchestrator heads-up; no cadence/Review CTAs); ADR amend (`2026-07-27_mc-flight-log-panel.md`)
- Mission Control Crew Monitor: denser `agent_step` feed for active-plan completed/running to-dos (kinds `run_plan` / `handoff` / `delivery` / `agent_step`; display cap 20); glossary amend (`2026-07-27_crew-monitor-vs-plan-monitor-glossary.md`)
- README Cockpit + getting-started / external-plan-review: Flight Log Live/Earlier + Warnings; Crew Monitor denser step feed

### Added

- Mission Control **Flight Log** (ex-Field Report card): HANDOFF Gaps only as current (large) + past (smaller) clickable cards; gitignored `.cursor/context/flight-log.json` history ledger (cap 15); ADR `2026-07-27_mc-flight-log-panel.md`
- Opt-in Mission Control LAN broadcast: `/dashboard-broadcast`, `agent-kit dashboard-broadcast`, `npm run dashboard:broadcast`; non-loopback bind requires `MISSION_CONTROL_TOKEN`; static/snapshot/SSE gated; config writes stay loopback-only (`2026-07-27_mission-control-opt-in-lan-broadcast.md`)
- ADR: Mission Control opt-in personal LAN broadcast (`/dashboard-broadcast` + token gate); narrowly supersedes personal-local-only for trusted LAN only; `/dashboard` stays loopback-first (`2026-07-27_mission-control-opt-in-lan-broadcast.md`)
- ADR: `/plan-review-triage` batch HITL when multi-path outcomes are uniform (one Ask; durable heading on every target; sequential fallback when mixed); Field Report **Review all** paste target unchanged (`2026-07-27_plan-review-triage-batch-uniform-hitl.md`)
- Plan audits launcher: `--wait-monitor` freshness (`mtime >= arm-epoch` or `<!-- audits-wait-fresh: created|updated -->`); dry-run prints arm-epoch and stale/missing; exit `3` on stale timeout
- ADR: mandatory chat `--wait-monitor` with freshness gate and same-session triage Ask; ban Final HANDOFF "after monitor lands" as happy-path continue (`2026-07-27_audits-wait-freshness-enforce.md`)
- Plan audits launcher: optional `--wait-monitor` / `--wait-timeout` (default 900s) to poll for `plan-monitor-<slug>.md` after visible arm or standalone; exit `0` created/ok, `3` timeout, `4` soft-fail while waiting; dry-run prints wait path/timeout (ADR `2026-07-27_audits-post-spawn-monitor-watch-continue.md`)
- ADR: post-spawn monitor watch then continue to `/plan-review-triage` Ask after visible autonomous audit arm (honesty until monitor file exists; triage and `/git-prod` HITL intact) (`2026-07-27_audits-post-spawn-monitor-watch-continue.md`)
- `externalPlanReview` config keys for autonomous audits: `mode` (`paste` | `autonomous`), `midBatchAudits`, `preflight` (`off` | `warn` | `block`); Mission Control Config allowlist + UI; example + docs + guards tests
- L0 audits pre-flight on `/continue-plan`, `/run-plan`, `/run-plan-all`, `/hotfix` (`preflight` off/warn/block); exhaustion and `/run-plan-all` mid-batch arming prefer visible autonomous launch when `mode: autonomous`

### Fixed

- Mission Control: delete orphaned Field Report attention-stack render helpers + CSS from `dashboard.html` (Flight Log Gaps-only); retarget pinning tests; rewrite `/field-report-resolve` and getting-started so they no longer describe Resolve all / Review all MC UI
- Dogfood memory: wait-monitor false-ready on pre-existing `plan-monitor-*.md` (existence-only poll); freshness gate + mandatory chat `--wait-monitor` (`errors/2026-07-27_audits-wait-monitor-stale-preexisting.md`; ADR `2026-07-27_audits-wait-freshness-enforce.md`)
- Dogfood memory: cadence WARNING already-clear claim-check is a no-op close (empty ledger + dismissed window id = `subject_resolved`; cancel triage/product-fix when owed set empty) (`decisions/2026-07-27_cadence-warning-already-clear-claim-check.md`)
- Dogfood memory: autonomous launch then manual `done` continuation dual-fence (`errors/2026-07-27_audits-autonomous-launch-manual-done-continuation.md`); docs Troubleshooting row for wait-then-triage
- Dogfood memory: paste dual-fence, invisible agent-shell `claude -p`, and bare `/plan-review-triage` footguns (`errors/2026-07-27_audits-*`); prefer-autonomous decision note
- Audits ADR: autonomous plan review contract (visible auto-launch, mid-batch + queue-end audits, audits pre-flight on plan-run commands; paste-only demoted to fallback) (`2026-07-27_audits-autonomous-plan-review-contract.md`)
- Plan audits launcher: visible auto-launch (`--autonomous` / config `mode: "autonomous"`) via macOS Terminal.app or Linux emulator; `--paste-only` fallback; `--dry-run`; mid-batch `--batch` arms; soft-fail if `claude` missing; headless CLI always passes `--print`
- Glossary ADR: Crew Monitor (Mission Control live-activity UI) vs `plan-monitor-*.md` / Field Report external-review evidence; file/DOM/CSS conventions unchanged (`2026-07-27_crew-monitor-vs-plan-monitor-glossary.md`)
- `/hotfix`: L0 command for narrow urgent work (confirm → mini plan ≤4 to-dos → `/run-plan` tick contract); ADR `2026-07-27_hotfix-command-mini-plan.md`
- Mission Control product posture ADR: personal local-only (loopback-first); remote/shared multi-user auth/CSRF rejected as product goal (`2026-07-27_mission-control-personal-local-only-posture.md`)

### Changed

- Mission Control: Field Report card/nav renamed **Flight Log**; Gaps move off Current mission into Flight Log; attention-stack Review all / Resolve all / cadence rows leave that panel (autonomous audits remain the review path) (`2026-07-27_mc-flight-log-panel.md`)
- Mission Control Checklist: plan Actions **Start** → **Run (manual)** (`/continue-plan`) + **Run (auto)** (`/run-plan`); header **Add all** → **Run all** (still copies `/run-plan-all`); copy-only paste unchanged (`data-focus-key="checklist-add-all"` stable). ADR `2026-07-27_mc-checklist-run-manual-auto-labels.md`
- L0 `/plan-review-triage` Step 6 + HITL table: multi-path uniform batch Ask (durable heading per file); mixed sequential fallback; external-review / **Review all** / queue-end copy prefer one paste + one Ask when uniform (does not reopen wait-freshness or cadence-clear owners)
- L0 chat audits: always `--force --autonomous --wait-monitor` on autonomous arm; AwaitShell until exit `0|3|4`; mid-batch one arm+wait (or one `--batch` + wait_all); queue-end triage with explicit path list (`/run-plan`, `/run-plan-all`, `/plan-external-review`, HITL gate table; ADR `2026-07-27_audits-wait-freshness-enforce.md`)
- L0 audits post-arm: after visible autonomous (or paste-then-running) audit arm, wait for `plan-monitor-<slug>.md` then continue into `/plan-review-triage` Ask (`/run-plan`, `/plan-external-review`, `/run-plan-all` queue-end); mid-batch waits for file only (no mid-queue triage Ask); never claim finished without the file; `/git-prod` stays separate (ADR `2026-07-27_audits-post-spawn-monitor-watch-continue.md`)
- Mission Control Current Mission card (`#now-execution-panel`): Spotlight stack — Gaps alert above the stepper when present; Current step remains the sole full body; Previous/Next compact muted one-liners; meta + copy actions as a quiet footer (CSS/markup order only; ADR `2026-07-27_mc-current-mission-spotlight-stack.md`)
- `/run-plan` Auto no-regression hygiene: never co-pack Task with staging AwaitShell / parallel heavies; first-tick Auto cooldown recommend (15000) when `interTickCooldownMs` is `0` without changing the global default; plan authoring splits docs-only vs product ticks for more inline-first (ADR `2026-07-27_auto-run-no-regression-invariants.md`)
- Mission Control: Per-plan queue-role Checklist pills (NEXT UP / QUEUED / executing / queue done) use transparent backgrounds (color + mark cue only); lifecycle and attention pills stay solid fills
- Mission Control: operator-facing Cockpit nav/card label is **Crew Monitor** (README Cockpit table + plugin-ux assertions); distinguishes live-activity UI from Field Report `plan-monitor-*.md` evidence (DOM `#hero-activity`, CSS `.monitor-row*`, icon kind `monitor` unchanged)
- Docs honesty: consumer `npx` / `install.md` installs kit L0 only; Mission Control `dashboard/` runs from an agent-kit tree that ships `dashboard/start.mjs` (README, getting-started, install.md prerequisites Node 20+)
- Getting started: short After install checklist (personal path); `/agent-kit-onboard` notes Mission Control as optional post-essentials (not a blocking readiness check)
- Mission Control Monitor delivery subtype chip glyphs (BMP): feat✦ fix⚙ docs✎ chore⚒ pr⑂ ship✈ (colors unchanged; PR no longer shares plan_progress ⚑)
- Mission Control Monitor: solid resting chips only (no inset kind ring) with distinct delivery subtypes by Conventional Commit / PR shape (`feat` / `fix` / `docs` / `chore` / `pr` via `refs.commitType`; cyan ✔ fallback); live-actions-only allowlist unchanged (`run_plan` / `handoff` / `delivery`)

### Fixed

- Mission Control Field Report cadence WARNING: hairline separator on `.attention-actions-per-plan` so bulk CTAs and the per-plan Copy review list read as two visual tiers (copy-only behavior and button order unchanged)
- Mission Control Field Report cadence: bulk CTAs (Copy batch external review + Copy resolve) sit apart from the per-plan Copy review list; long `--batch` shell targets copy via `data-copy-*` (not onclick JS literals) with paste-only toast/title honesty
- Mission Control: primary scroll regions (`.content`, `.panel-scroll-body`, `.live-activity-feed`) use `--mc-scroll-gutter` so inner cards clear the 6px scrollbar thumb; panel scroll-offset preserve unchanged
- `/run-plan` `inline_first`: clarify ignore-unless-lightweight (not force-inline); failed worker_type / product `read_scope` / findings checks ignore the flag and stay Task; no silent inline after Task API-limit abort (`context-guardian` + stop table); ADR `2026-07-27_run-plan-inline-first-qualification-gap.md`
- `/plan-review-triage` bare (no paths): select **untriaged** monitors (git-fresh → HANDOFF-aligned → scan), never "newest mtime wins" alone; external-review launcher + prompt print explicit `/plan-review-triage` path lists after review so batch monitors are not missed behind bulk-touched older files
- Port B `install.md`: include `.cursor/scripts/field-report-cadence-bump.sh` so the drag-install table matches `L0_ARTIFACTS` / registry (canonical-inventory test)
- Mission Control Field Report: `listUnreviewedReviewTargets` records every External-report slug before the triage gate so terminal plans with an already-triaged monitor are not counted as owed (cadence ADR §4)
- Mission Control header: inset Home / Refresh / More hitboxes (`--mc-header-control-size: 24px`) so hover fill no longer flushes the 32px header borders; tighter trailing pad (`--mc-header-pad-x-end`) so More sits closer to the IDE ellipsis; HANDOFF health treats present idle Plan (`none` / null) as ok (missing/unparsable HANDOFF still warns)

### Added

- Mission Control Current mission: mode-aware copy-only **Copy `/continue-plan`** plus a short new-chat hint when HANDOFF Mode is manual / continue-plan (idle Quiet cockpit still **Copy `/start-project`** only; continuous/queue keep plan path + staging CTAs). ADR `2026-07-27_mc-manual-mode-next-step-ctas.md`
- Mission Control: harness regression for `#navMoreBtn` / `.nav-more-menu` overflow escape (`position: fixed` + `positionNavMore` / trigger-rect / resize); locks the 2026-07-25 clip fix so header chrome edits cannot silently regress (mirrors Checklist Actions overflow test)
- Mission Control Checklist: **Copy path** in plan Actions menu (clipboard path / filePicker; Start/Edit/Cancel stay chat paste)
- Mission Control: surface HANDOFF `- **Gaps:**` in the Current mission panel (`parseHandoffMarkdown` + `now.gaps`; hide when absent/`none`); closes deferred residual R-06
- Field Report activity review cadence: warning after N `/run-plan` ticks (default 3) or `/run-plan-all` queue complete when unreviewed work remains; gitignored cadence ledger + `fieldReportReviewCadence` config; batch `--batch` paste-only launcher + per-plan CTAs; `/field-report-resolve` accepts `attention:cadence:<windowId>` (ADR `2026-07-27_field-report-activity-review-cadence.md`)

### Changed

- Docs: denser manual plan-mode operator playbook in `docs/getting-started.md` (Ask before unit, one phase per chat, suggest `/git-staging`, new chat → `/continue-plan`) plus an all-modes which-command-next chooser; cross-links from `autogit/plan-routine.md` §5 and README (no Gate A/B or tick-contract rewrite)
- Plan template + `autogit/plan-routine.md`: authoring notes for `inline_first` (opt-in only; ignore-unless-lightweight; good/bad YAML; ADR/docs ticks use `docs-repo` + allowlisted `read_scope`) so false opt-in does not burn Task quota (ADR `2026-07-27_run-plan-inline-first-qualification-gap.md`)
- Docs: Mission Control production-ship constraints (loopback-first, warn-only `HOST`, no remote hosting without a separate auth plan, resource vs Agent-quota boundary) in `docs/getting-started.md`; README Dashboard links to the section
- Mission Control: painted-clip for open `#navMoreMenu` stays an explicit **manual dogfood gate** (DevTools rect / screenshot vs overflow ancestors); CI keeps the PR #403 string/regex lock only (ADR `2026-07-26_mission-control-plugin-ux-validation-depth` — no JSDOM/Playwright). Operator steps live on the `escapes nav More menu…` harness comment.
- `/run-plan` tick-close, worker Rules, `autogit/gitupdate.md` staging Prompt, and command-worker template: reinforce add-by-name staging for `.cursor/memory/plan-monitor-*.md` (no broad `git add` of memory WIP)
- Mission Control Field Report: Copy chat id `title`/`aria-label` uses a documented HTML mirror of `PROMPT_RESUME_GUIDANCE` (ESM cannot load in the inline script); tests lock the two strings together
- Plan-monitor consumer awareness: Broad Intake (`/start-project`, `/backlog-add`), `/continue-plan`, memory-loop CHECK, `/git-staging` hygiene, and named agent prompts consult theme-matched `.cursor/memory/plan-monitor-*.md` (and `plan-review-*` audits); Field Report detection and external-review arming unchanged (ADR `2026-07-27_plan-monitor-consumer-awareness.md`)
- Mission Control Field Report: header **Triage all** renamed **Review all**; bulk copy is gap-filtered (open residuals / Still open / standing findings only); `/plan-review-triage` multi-path skips already-triaged and no-open-residual paths; per-row Copy triage unchanged
- Mission Control: live refresh preserves `.panel-scroll-body` scroll offsets (and re-opens Checklist Actions when the plan key still exists); still yields to in-flight `pendingAnchorScroll`
- Mission Control Field Report: resume guidance for unanswered prompts is tooltip/aria-only on **Copy chat id** (no repeated `.attention-guidance` card body); toast unchanged; copy-only past-chat picker contract preserved
- `/run-plan` + external plan review: enforce `externalPlanReview.autoRemediate` (default false) as a findings-only remediation gate (fix-agent Task vs residuals backlog plan); review workers must not auto-fix product code; launcher injects `autoRemediate` into the Claude prompt; `/run-plan-all` subagent template carries the rule (ADR `2026-07-27_review-workers-findings-only-autoremediate.md`)
- `/field-report-resolve`: prompt claim-check returns `answered` and `subject_resolved` (path/plan evidence basenames only); dismiss when either is true. Dashboard `isPromptClearedByPlanLifecycle` stays exact-`*.plan.md`-refs-only (intentional divergence). ADRs `2026-07-25_mission-control-field-report-source-contract` / `…-dismissals` amended 2026-07-27.
- `/run-plan-all`: external plan review Ask/paste runs **once at queue end** only; mid-queue advances without review pause (non-stop after confirm); Field Report owed covers skipped monitors; supersedes per-plan pause ADR (`2026-07-27_run-plan-all-external-review-queue-end.md`)
- Mission Control: press/scale click animation (`:active` → `scale(0.98)`) applies only to interactive controls (`.health-item`, `.empty-state-btn`); removed from static `.card` panels and dead `.plan-card:active`; `prefers-reduced-motion` overrides stay in sync
- API limit enforcement audit (Phase 4c): HANDOFF template and plan-handoff rule add `- **Gaps:**` machine field and single-plan `- **Mode:**` vocabulary; quota-stop Mode pattern (`— STOPPED: API/usage limit`); `/continue-plan` API-limit pre-flight mirrors `/run-plan`; Ask-questions numbered-list fallback cross-link after Auto→Grok

### Added

- Mission Control: primary Home return outside the More menu (clickable header brand + `#headerHomeBtn` beside refresh, section-title Home back on secondary views); overflow Home kept as secondary
- API limit enforcement (audit Phase 2): `/run-plan` / `/run-plan-all` pre-flight refuse after an API/usage-limit HANDOFF stop until operator confirms recovery; Auto continuous runs recommend `interTickCooldownMs` **15000** (default stays `0`); Mission Control Config hint; ADR amend + decision `2026-07-27_api-limit-enforcement-levers.md`; getting-started model/quota tip; no Mission Control SSE/poll throttle as Agent quota fix
- API limit enforcement audit (Phase 3 close-out): durable plan-review audit Phases 0–3; dogfood checklist verified (limit hit → clean stop → HANDOFF → operator recovery on 2026-07-27, including consecutive Task aborts)

- `/run-plan-all` consolidation apply helper: `.cursor/scripts/run-plan-all-consolidate.sh` registered as L0 (install / `l0.ts` / registry; dry-run default, `--apply --approved`, drop/archive, HANDOFF queue rewrite, merge checklist; backlog CRUD must not rewrite in-flight queue); also aligns `run-plan-all.md` and backlog CRUD commands into `l0.ts` / Port B with the registry
- CLI plan-loop harness: `run-plan-all-orchestrator` decision helpers + vitest guards (confirm Ask blocks dispatch, malformed summary does not advance cursor, HANDOFF queue field round-trip, in-window implement forbid for transcript 606a14a5)
- `docs/getting-started.md`: `/run-plan-all` operator path (when to use, six-way confirm Ask table, resume mid-queue, named-model tip, Checklist Add all); cross-link from `autogit/plan-routine.md` References
- Consumer autoupdate **check** (opt-in, notify-only): `agent-kit update --check [--json] [--respect-prefs] [--stamp]`; config prefs `updateCheck.enabled` / `intervalDays` (default off) and `updateApply.auto` (default `false`); sessionStart advisory via `session-plan-guard.py`; Mission Control Config toggles check prefs only; factory/dev registry skip; apply remains `/update` Ask HITL (never silent L0 write)
- Mission Control Checklist: **Add all** header button (empty and populated) copies `/run-plan-all` for chat paste (`chatInput`); copy-only, no Run queue / HANDOFF writes
- `/update` slash command: consumer-mode Agent Kit layer update from the public registry (version compare, diff, Ask confirm, protected paths respected; distinct from public sync)
- Cursor theme: replace filled astronaut-helmet SVG with stroke helmet mark (matching `agent-kit-cursor-theme.svg`). Normalized viewBox for 16px chrome, `currentColor` stroke. Remove root staging file.
- Cursor theme: redraw spaceIconSvg kinds (current-mission, monitor, field-report, checklist, more-sections) in the thin stroke language (0.5px, matching logo-cursor). Update stroke-width assertion in plugin-ux-validation test.
- Cursor theme: extend spaceIconSvg with section icons for More menu (overview, plans, activity, agents, skills, commands, health, git, memory, terminals, processes, config). Replace decorative colored dots in #navMoreMenu with section icons. Keep live status dots (health, git, terminals, processes) intact.

- Mission Control Field Report: restore unanswered agent-prompt rows (transcript scan → `buildAgentPromptItems`) with copy-only **Copy chat id** (`pastChatPicker`) and **Copy resolve** (`/field-report-resolve attention:prompt:<chatId>`); Resolve all includes visible prompt ids with report ids
- Mission Control design tokens: `--mc-radius-pill` (999px) for slash-command-style status capsules
- Backlog CRUD slash commands (already released via #358; not re-authored here): `/backlog-add`, `/backlog-edit`, `/backlog-delete`, `/backlog-cancel`
- Mission Control Config tab: More-menu Config section edits allowlisted `.cursor/context/config.json` prefs (`autoHandoff`, `interTickCooldownMs`, `externalPlanReview.*`, `agentPersona`) via loopback `PUT`/`PATCH /api/config` (merge-safe; ADR `2026-07-26_mission-control-config-write-allowlist.md`)
- Agent Personas: chat/CLI character packs under `registry/personas/` (`persona.json`, schema `persona-pack.json`) with config key `agentPersona`; bounded compatibility reads for legacy `workspaceSkin`
- Mission Control Cursor Interface Skin: compact astronaut-helmet mark (`dashboard/logo-cursor.svg`) for header and favicon when `data-dashboard-skin="cursor"`; Legacy keeps `dashboard/logo.svg`
- Mission Control Current mission execution timers: discreet total and per-stage (to-do) elapsed in `now-meta`, gitignored local observation ledger (`.cursor/context/mission-timing.json`), freeze on completed, omit on idle; live text tick while executing (ADR `2026-07-26_mission-control-execution-timers.md`)
- Cursor Auto API hit-limit remediation: ADR-lite with symptom matrix (7 rows), hard-stop decision tree, and operator playbook (Phase 0-1)
- `/run-plan` and `/run-plan-all` stop tables: API / usage hit limit stop condition, revert to-do to `pending`, HANDOFF with stop reason, recommended model switch (Phase 1)
- Context-guardian: quota-blocked session section — hard stop with HANDOFF, not "keep coding"; operator message to switch off Auto or wait for quota reset (Phase 1)
- Optional inter-tick cooldown (`interTickCooldownMs`) in `.cursor/context/config.json` for long `/run-plan` Loop and `/run-plan-all` queues (Phase 2)
- Model guidance for long runs: prefer named model (Claude Opus, Sonnet 4.6, Composer 2.5 Fast) over Auto; parallel heavy Tasks discouraged (Phase 2)
- Field Report owed unreviewed plans: `buildOwedReviewItems` detects terminal-lifecycle plans (completed/parked/archived) with no matching `plan-monitor-<slug>.md`; emits `owed` items (capped at 8) with copy-only external review command (`pasteDestination: terminal`); dismissable via ID-only dismissals store; source-contract ADR amended
- Field Report dashboard renders boxed Unreviewed plans group with plan name + copy external review command (`pasteDestination: terminal`); empty states distinguish "no monitors", "no unreviewed plans", and "both clear"; existing Blocking/Debt monitor rows unchanged
- Mission Control cockpit understands the `/run-plan-all` queue: `parseHandoffMarkdown` parses `Run queue`, `Queue cursor`, `Queue status`, and `Queue outcomes` (false-negative policy on backtick noise); the semantic model exposes `missionControl.runQueue`, `now.nextUpPlan`, and per-plan `queueRole` / `queueIndex`; a completed Current mission names the next-up plan on the Next row instead of `None: mission complete` when the queue has more work; Checklist sorts by approved queue order with additive Next up / Queued / Executing role pills (lifecycle pills and executing-only shimmer unchanged; copy-only, no dashboard queue writes; ADR `2026-07-26_cockpit-run-plan-all-queue-awareness.md`)
- Checklist plan lifecycle: HANDOFF Backlog parser accepts both `Backlog plans` (canonical) and `Backlog` (short alias) field labels
- Checklist plan lifecycle: never-started plans (`completed: 0, inProgress: 0`) classify as Backlog instead of Incomplete — fixes `0 of N` false positives for Gate-A queued plans
- `/start-project` Gate A: single composite question merges active-plan disposition and write confirmation — four options with active plan (backlog+write, park+write, modify, cancel), four without (write, write+backlog, modify, cancel); Gate B always offers `Add to backlog` (Mode STOPPED) distinct from `Stop here` (plan stays active); fallback rule: one numbered list per message
- `/update` registered as L0 in `registry/registry.json` and listed in `docs/coherence-inventory.md` so consumer installs receive the slash command
- Mission Control More menu: Home item at the top returns to Overview (`showSection('overview')`) while keeping keyboard roving and Skins radios

### Fixed

- Mission Control Cursor skin: `dashboard/logo-cursor.svg` header/favicon strokes use hardcoded `#e4e4e4` (Cursor `--text-primary`) instead of `currentColor`, which resolves to black under the `<img>` tag (same class of bug as the Legacy logo fill fix)

### Changed

- `/run-plan` inline-first: lightweight docs-only to-dos (CHANGELOG, memory index, L0 markdown close-out) implement in-session during orchestrated runs when `read_scope` is docs-only and there is no findings contract; `inline_first` / `force_task` plan frontmatter; ADR `2026-07-27_run-plan-inline-first-lightweight-todos.md` (quota mitigation after delegation enforcement)

- `/run-plan-all` external plan review: **queue-end only** (non-stop mid-queue); mid-queue skips stay Field Report owed; ADR `2026-07-27_run-plan-all-external-review-queue-end.md` (supersedes per-plan pause)
- `/run-plan-all` PO synthesis: mandatory Task(`explore`) via `command-worker-prompt.md` (main window reviews report + confirm Ask only; inline fallback if Task unavailable); `autogit/plan-routine.md` delegation table row
- Mission Control Checklist pills (lifecycle + queue-role) and Current Mission badge: character mark + UPPERCASE label (CSS `text-transform: uppercase`; JS maps stay Title Case) replaces colored `.dot`; queue-role pill joins the stroke-free solid-fill family (`border: none`, `--mc-radius-pill`, solid `*-bg` surface); next-up mark uses inline SVG monochrome fallback (⏩︎ never renders as colorful emoji); non-color cue tests updated for the frozen mark table; ADRs `2026-07-27_mc-queue-role-pill-stroke-free-marks`, `2026-07-27_mc-pills-uppercase-labels`

- Mission Control Field Report section icon: redraw `paths['field-report']` in `spaceIconSvg()` as a handheld radio with antenna, speaker grille, and side PTT paddle so the glyph reads as radio PTT (not a person) in Cockpit nav, card title, and empty-state hero; remains distinct from More-menu `agents`
- Mission Control live refresh: watch `~/.cursor/projects/<slug>/agent-transcripts/` so Field Report prompt Action rows refresh after transcript flush within `WATCH_DEBOUNCE_MS` (400ms), not only on the 15s periodic; periodic remains fallback when watch is unavailable (source-contract ADR amended)
- Mission Control Monitor section icon: redraw `paths.monitor` in `spaceIconSvg()` as concentric rings + sweep wedge so the glyph reads as radar (not a gauge) in Cockpit nav, card title, and empty-state hero
- Mission Control Legacy skin: `dashboard/logo.svg` outline fills use `#e2e8f0` (header text color) instead of near-black `#3C3C3B` so the astronaut mark stays visible on the dark header; highlight layers and blue-cyan gradient unchanged. Cursor skin still uses `logo-cursor.svg`
- Mission Control Checklist: recent-plan cards replace whole-card **Copy path** with an **Actions** dropdown that copies chat commands (`/continue-plan`, `/backlog-edit`, `/archive-plan`) for Start / Edit / Cancel; copy-only to `chatInput`; Plans accordion and Field Report path copy unchanged
- Mission Control More menu: inject the 12 section icons via `injectCockpitNavIcons()` + `spaceIconSvg()` and remove duplicated inline SVG markup from `#navMoreMenu`; live status dots and item aria/onclick attributes unchanged; a11y name-loop covers all 12 section kinds
- Mission Control Field Report: drop portfolio plan-state NOTE kinds (`backlog` / `parked` / `incomplete`) from the attention stack; Checklist plan cards remain the portfolio surface; empty-state copy covers readiness, unanswered prompts, and External reviews only (source + dismissals ADRs amended; supersedes `field-report-attention-not-portfolio`)
- `/field-report-resolve` and `FIELD_REPORT_ATTENTION_ID_RE` accept `attention:prompt:<chatId>` beside `attention:report:<slug>`
- Mission Control chrome icons: header refresh joins the 16px / stroke-1.5 workbench shell with `spaceIconSvg` and `nowMetaIconSvg`; empty-state heroes scale via `--mc-chrome-icon-size` multiples (no hard-coded 32/28px)
- Mission Control lifecycle, attention-severity, and queue-role pills: use `--mc-radius-pill` capsule geometry (Cursor slash-command style) instead of `--mc-radius-sm` chrome squares; idle monitor chips remain at 999px
- Mission Control Cursor Interface Skin: `dashboard/logo-cursor.svg` swaps stroke line-art for the filled astronaut helmet path (header + favicon at 16px); Legacy `logo.svg` unchanged
- Mission Control dashboard: remove dead `.attention-group-label` CSS (and two dependent selectors) left after Checklist notes UI removal; no markup emitters remained
- Mission Control empty states: Cockpit section empties (Quiet cockpit, Listening, All clear, Empty board / Empty hangar) show the matching `spaceIconSvg` fineline tab icon centered above the headline via optional `iconKind` on `renderEmptyStateCta` (decorative; secondary panels unchanged)
- Mission Control Cursor Interface Skin: replace robot-outline mark with compact astronaut-helmet line art (`dashboard/logo-cursor.svg`, path unchanged); global chrome density via `--mc-header-height: 32px`, header logo on `--mc-chrome-icon-size`, and shared `--mc-status-dot-size: 7px` for `.dot` / `#statusDot` (Legacy `logo.svg` unchanged)
- Monitor return-brief hierarchy: icon-only status chips (kind gloss on hover/aria), colors aligned with Current mission / lifecycle solid tokens (`run_plan` uses executing green), row order chip → structured action line → trailing time, and producer labels as `{actor} · action · …` for tick/handoff/plan/delivery
- Mission Control serve: raise `dashboard-data.mjs` `execFile` timeout from 15s to 60s (override via `AGENT_KIT_DASHBOARD_DATA_TIMEOUT_MS`) so cold snapshots on large dogfood repos no longer flip the badge to Degraded with empty cockpit panels; timeout errors now name the limit explicitly
- Mission Control empty states: shared `renderEmptyStateCta` (headline + support + optional copy-only CTA); cockpit and secondary panels use kit-voice copy; Field Report empty reflects the unified attention inbox (plan-state + readiness + External reviews); CTAs name paste destinations only (no Open)
- Rename chat/CLI character packs from workspace skins to Agent Personas (`agentPersona`, `registry/personas/`, docs `personas-contract.md` / `creating-personas.md`); Mission Control Interface Skins (`legacy` / `cursor`) unchanged
- Field Report unifies plan-state and readiness cards with External reviews in one attention stack (kind + severity pills; severity-first sort); Checklist drops the "Plan states and readiness needing a decision" notes group and keeps plan cards only
- Monitor hero identity: prefer kit agent, else `orchestrator` for delivery rows without an agent, else plan name from `refs.plan`, else System; missing timestamps leave the time column empty (no kind-tag duplicate)
- Monitor classification chips show icon and kind tag at rest (no hover/focus width or opacity expand)
- Monitor feed layout polish: calmer row spacing, clearer chip icons/tags, and stronger identity vs label hierarchy (resting-chip and single-roll contracts unchanged)
- Monitor delivery labels include a brief ship subject (squash title or first absorbed commit) plus PR # and sha, instead of count-only Shipped/Merged strings
- `/plan-review-triage` Write residuals plan copies a ready-to-paste `/start-project with this goal: …` prompt to the clipboard (pbcopy/xclip/clip)
- Mission Control Checklist cards and Plans rows now show ratio progress bars; executing plans shimmer when motion is allowed, while other lifecycle states remain static
- `/run-plan-all` is now a pure orchestrator: after queue confirmation it dispatches one Task subagent per plan (command, L0 mirrors, ADR) instead of implementing plan to-dos in the orchestrator window
- Checklist plan lifecycle: `classifyPlan` fall-through checks `completed > 0 || inProgress > 0` before returning `incomplete`; `0 of 0` plans return `backlog` (implicit queue)
- HANDOFF template now includes `Backlog plans` and `Parked plans` fields in Work Status section
- Monitor hero feed flattened from agent-grouped headers-and-sub-rows to a single flat newest-first list with inline classification chips (icon + kind tag), identity from agent / orchestrator / plan / System (consecutive identical collapsed), and preserved copy-only keyboard affordance; dead stagger classes replaced with per-row `.monitor-row.stagger-fade`

### Changed

- Monitor hero refocused from git-tree display to agent-activity stream: rows group by agent identity with plan context (plans without a declared `agent:` group under `system`)

### Removed

- Mission Control semantic-model: removed stale-group helpers (`FIELD_REPORT_STALE_MS`, `isFieldReportItemStale`, `partitionFieldReportByStaleness`) — no remaining callers after Phase 1 flatten of blocking section; browser bulk-resolve mirror already dead
- Mission Control Field Report tests: removed stale-group and browser-bulk mirror tests that expected the old nest chrome; kept all contract tests for `fieldReportResolveAction` and per-row CTAs (113 tests pass)

### Added

- Mission Control Field Report: header bulk CTAs — **Triage all** copies `/plan-review-triage` with every visible report path (blocking first, then debt); **Resolve all** copies `/field-report-resolve` with every visible attention id; both hidden when empty; new `fieldReportTriageAllAction()` helper in semantic model (202 tests pass)

- Mission Control plugin UX validation: assert dashboard HTML never embeds `vscode://` or `cursor://` protocol URIs (locks the copy-only paste-destinations contract after residual A close)
- Mission Control plugin UX validation: assert all six plan lifecycle keys stay distinguishable without color alone (unique labels, marks, pill text, and aria)
- Mission Control: the semantic model emits durable inventory events (`agent`, `skill`, `command`, `memory` added/removed/changed) with stable ids and previous-baseline dedupe, feeding the upcoming unified Activity feed; the Monitor hero keeps its curated kind allowlist so inventory events never appear there
- Mission Control: the Activity tab renders a unified newest-first feed merging the full semantic stream (including inventory events) with client diagnostic events, deduped and capped, with type accents, per-source labels, and preserved copy-only targets; per-refresh "Data refreshed" rows are replaced by a summarized last-refreshed heartbeat
- Mission Control: the Activity feed gains per-source filter chips (All / Plans / Git / Agents / Skills / Commands / Memory / Terminals / Processes) as a keyboard-navigable radiogroup with focus rings and reduced-motion support, filter-aware empty states, and a `navActivityBadge` that reflects the full unified feed count
- `/archive-plan <plan-file>`: copy-only command that removes a plan from the HANDOFF parked list and moves it into `.cursor/plans/archive/`, confirmed with Ask questions; Mission Control may only copy the command, never mutate in-panel
- `/field-report-resolve <attention-id>`: copy-only command that appends a Field Report attention id to local gitignored `.cursor/context/field-report-dismissals.json` (IDs only, no transcript body); Mission Control Field Report rows expose **Copy resolve command**
- `/field-report-resolve`: per-id claim-check contract — agent must locate, verify, and decide dismiss eligibility for each attention id before appending to the dismissals store; skip when the claim is still open (HITL or triage still required)
- Mission Control: Skins group in the More menu with Legacy (current palette, default) and Cursor (Cursor-like base chrome with Agent Kit semantic highlights); applied without reload, persisted under the `agent-kit:dashboard-skin` browser preference, keyboard accessible with `menuitemradio` selected state

### Changed

- Mission Control Field Report: each External review card shows a short, HTML-escaped findings summary under the label (numbered Residual items, else the Standing finding, else the Full-review Outcome, else `No structured findings extracted`), capped at ~240 characters so a human can triage from the card without opening the monitor file; triage, dismissal, and lifecycle classification are unchanged (ADR amendment `2026-07-25_mission-control-field-report-source-contract.md`)
- Mission Control Field Report: untriaged External reviews stay visible after plan lifecycle demotion; blocking and debt items render in one flat list (blocking first, orange highlight on blockers; no Review debt / Older waits nests or bulk resolve chrome); surfaced cap raised to 20; triage headings and ID-only dismissals remain the only hard hides (ADR `2026-07-26_mission-control-field-report-review-debt-inbox.md`)
- `/plan-review-triage`: supports multi-path sequential walk (`/plan-review-triage <path1> <path2> ...`) with per-monitor Ask questions gates, path skipping for nonexistent monitors, and stopping contract (Phase 3)
- `/field-report-resolve`: bulk copy target wording updated from "Older waits group" to "Field Report header"; documents the Resolve all header button (Phase 3)
- Mission Control Field Report Review debt ADR: render clause amended to reflect shipped flat list (no collapsible stale-group pattern for debt rows; Phase 3)
- Mission Control plugin UX: record that validation stays string/regex against dashboard source (no JSDOM dependency) until a named behavioral regression class justifies richer interaction tests
- Mission Control Cockpit: desktop widths show a 2x2 overview fold (Current mission, Monitor, Field Report, Checklist) without page scrolling, hide the Cockpit subheader, and scroll overflowing panel content internally; the More menu lives in the header at all widths (not only at ≥1024px)
- Mission Control Current mission: the step progress bar shimmers on the current segment (gated by `prefers-reduced-motion: no-preference`, disabled under reduce); the executing status chip drops its glow/pulse and keeps green fill plus the ▶ mark as the live cue
- Mission Control Field Report: section carries only untriaged External reviews (agent prompts and HANDOFF awaiting-user gates no longer appear there; Checklist unchanged)
- Mission Control Field Report: each review row exposes Copy path and Copy triage command (`/plan-review-triage <path>`) for paste into a fresh chat; prompt/handoff chrome removed
- `/field-report-resolve` accepts multiple `attention:report:<slug>` ids in one paste (per-row Copy resolve command; Field Report no longer ships nest-level bulk resolve chrome)
- Mission Control: header Refresh control is a 32×32 icon-only button (inline SVG, `currentColor`); refreshing spins the icon (respects `prefers-reduced-motion`); no-data uses title/aria "Start server" instead of button text
- `/start-project`: when HANDOFF already has an active plan, Ask questions for disposition before writing HANDOFF (`Add new plan to backlog` / `Park current plan and activate new` / `Cancel`); never park the active plan silently. Backlog path keeps the current plan active, lists the new plan under `Backlog plans`, and skips Gate B. Mirrored in `cursor-plan-handoff`, `hitl-ask-questions`, `session-plan-guard`, and `plan-routine`; ADR `2026-07-25_start-project-plan-disposition-gate.md`
- `/plan-review-triage`: every outcome (Write residuals plan, Fix nits only, Ack and stop) must persist a durable `## Triage note` (or equivalent) on the monitor so Field Report clears untriaged rows; Ack and stop no longer relies on HANDOFF alone
- Mission Control: Cockpit top-nav active chrome uses muted fill and transparent border (no blue stroke), aligned with Cursor Plan & Usage
- Mission Control: Field Report attention rows and Checklist plan cards no longer render severity or lifecycle left bars; severity badges remain
- Mission Control: Monitor Recent activity and Activity feed rows drop the colored left rail (CSS and inline); event type stays visible via icon and label, and the presentation test now fails if a left-bar accent is reintroduced
- Mission Control: unanswered-chat rows identify the conversation (first-line snippet, chat id, quiet time, pending question) and pair the copied chat id with past-chat-picker resume guidance, staying copy-only
- `/run-plan` orchestration: review to-dos with a findings `worker_contract` dispatch workers with write access so they author plan findings; orchestrator transcription is fallback only (secondhand label + HANDOFF gap). Cross-linked from `autogit/plan-routine.md`.
- `/run-plan` staging-ready: workers must run applicable formatter/linter checks on touched files and report them under `Tests:` / `Validation:` before `Staging ready: yes`; orchestrator rejects yes without that evidence when formatted/linted files changed (pure markdown with no applicable linter may state none). Mirrored in `plan.md` template and `autogit/plan-routine.md`; cross-links biome format incidents in `.cursor/memory/errors/`.
- Multi-lens plan review findings persist to `.cursor/memory/plan-review-<plan-slug>.md` (versioned audit) at consolidate or plan close; active plans remain gitignored per public-tree guard. Convention in `memory-loop` rule and ADR `2026-07-25_plan-review-findings-durable-home.md`; 24h review backfilled in `plan-review-24h-full-review-and-fix.md`.
- `/summary` closes with an Ask questions gate for the next step (`Continue where we left off`, `Something else`, `Show more detail`); chat fallback when the tool is unavailable.

### Fixed

- Mission Control Checklist: Actions dropdown uses `position: fixed` + `getBoundingClientRect` (same pattern as nav More) so Start/Edit/Cancel are not clipped by `#recent-plans-panel` / `.panel-scroll-body` overflow; prefer open above, flip below when space above is tight
- Mission Control HANDOFF parsing: accept plain (no-backtick) `- **Plan:** name.plan.md` and recover Backlog/Parked/Run queue lists written as `##` headings when the `- **Field:**` bullet is missing; session hard rule + format warning steer writers back to bullet fields (ADR `2026-07-26_handoff-machine-field-contract.md`)
- Monitor delivery attribution: each delivery event resolves its plan from its own merge branch (exact plan-basename match after conventional-prefix strip); unresolvable branches carry no attribution instead of inheriting the active plan's name
- Monitor coalescing: the merge is the anchor and absorbs the commits beneath it, so real squash and merge histories collapse into one attributed delivery row and feature commits are no longer dropped; squash-merge commits anchor their own delivery; the unimplemented `windowMs` time-window claim was removed from the producer docs
- Monitor delivery rows: `refs.sha` restores the copy-only and keyboard contract (`role`, `tabindex`, `aria-label`, copy handler), `.monitor-sub-row` gains a token-based hover, and the stagger animation binds behind `prefers-reduced-motion`
- Monitor/Activity stream: each merge renders once (raw merge and absorbed commit rows superseded by a delivery are dropped), delivery events are no longer starved by the activity cap (producer `limit`), and `plan_progress` events carry the plan's `agent`
- Plan template and `autogit/plan-routine.md` document the plan-level `agent:` attribution field (kit agent id from `.cursor/agents/`, null fallback grouped as `system`, distinct from per-to-do `worker_type`)
- Mission Control Field Report: clear agent-prompt rows when every exact `*.plan.md` reference in the pending question is completed or parked/exhausted; demote External-review rows for the same terminal reviewed-plan lifecycle without marking them triaged (unknown or missing plan refs stay visible)
- Mission Control Field Report: lifecycle clear parses plan references from the untruncated pending question, so a live multi-plan wait whose active reference sits past the 200-character display cutoff is no longer cleared by a terminal reference before it
- Mission Control Field Report: a plan record whose frontmatter parses zero to-dos resolves as unknown for attention clearing (not completed), so a parse failure cannot hide a live prompt or External-review row on false terminal evidence
- Mission Control Field Report: the browser bulk resolve helper validates the attention-id allowlist before building the copied command, mirroring the semantic model so malformed snapshot ids cannot enter clipboard text
- Mission Control: refresh control is borderless with transparent idle background (fill only on hover), uses a centered Feather-style SVG, and spins on `transform-origin: 50%` so the icon no longer wobbles off-axis
- Mission Control: typography follows Cursor workbench defaults (`system-ui` sans, `13px` / weight `500` chrome labels, `16px` icons, `12px` descriptions, separate mono stack) instead of mixed sizes and a mono-in-UI font stack
- Mission Control: extend Cursor chrome scale tokens to More-menu labels, count badges, refresh icon box, and discreet meta icons (regression-locked; no lifecycle pill restyle yet)
- Mission Control: shared `--mc-*` structure tokens for radius, spacing, card/header padding, and meta type; Legacy/Cursor skins stay color/surface overrides on the same ladder
- Mission Control: lifecycle and Field Report severity labels use solid semantic fills (no outline), sharing one pill rule on the Cursor chrome ladder; adds `--orange-bg` for incomplete/warning
- Mission Control: polish pass removes dead refresh-flash CSS, aligns feed icons to the chrome icon token, and keeps focus-visible / reduced-motion contracts under live refresh
- Mission Control: Current mission status badges join the solid chip family (filled semantic surface, no outline, chrome tokens); live pulse and its reduced-motion fallback glow without a perimeter ring, and state marks plus the idle pill radius carry the non-color cues
- Mission Control: Checklist recent plan cards list up to 10 plans instead of 5
- Mission Control HANDOFF parsing: Parked/Backlog plan sections are multi-line blocks; only `*.plan.md` refs count (branch names and monitor paths ignored); `Backlog plans` is a first-class lifecycle with badge/sort/Checklist notes, mirroring parked zero-open → completed
- Port B `install.md` table includes `.cursor/commands/field-report-resolve.md` so the L0 inventory stays aligned with `packages/cli/src/lifecycle/l0.ts`
- Mission Control Checklist: readiness advisories stay while a check is `needs_choice` and clear only when the doctor report turns ready or `onboarding.deferredItems` records an explicit deferral with a reason; readiness rows carry the pillar `checkId` so `collaboration.provider` matches the `confirm-provider` action
- Mission Control live refresh: compact pretty-printed snapshots to a single SSE `data:` line, count silence only after validated payloads, keep periodic flush off the watch debounce, and generate snapshots asynchronously so the Live badge cannot mask a frozen panel
- Mission Control plan lifecycle: a parked plan with zero open to-dos classifies as completed instead of staying `PARKED` at N/N, while parked metadata is preserved
- Mission Control plan lifecycle: a HANDOFF that reports STOPPED or exhausted with all to-dos terminal classifies as completed even when the mode string mentions `orchestrated`, instead of reporting a live run
- Mission Control: Current mission and the overview footer stop presenting an exhausted plan as active
- Mission Control: a completed plan keeps the Current mission panel with a COMPLETED status, full N/N progress, its final completed step, and honest copy-only actions instead of collapsing to the IDLE empty state; IDLE is reserved for snapshots without a HANDOFF plan reference
- Mission Control lifecycle: HANDOFF transitions trust plan to-do status, so pending or in-progress work cannot render as completed or idle during the final tick, and terminal work remains visible as completed
- Mission Control semantic model emits `PASTE_DESTINATIONS` keys (`chatInput`, `pastChatPicker`) for `pasteDestination` instead of human label strings
- Mission Control: remove dead native-open helpers (`buildEditorFileUris`, `joinRepoRoot`) and unused `system.repoRoot` snapshot field left after the copy-only decision
- Mission Control empty-state copy uses colons instead of em dash sentence connectors (All good, No plans yet, No commands registered, and similar)
- Superseded ADR for protocol-open trimmed to history-only; current behavior remains the 2026-07-25 copy-only paste-destination record
- L0 commands (`/start-project`, `/git-prod`, `/run-plan`, `/summary`): em dash sentence connectors replaced with colons or punctuation per kit hygiene
- Public sync auto-merge uses squash merge (`--squash --auto`) so CI matches the public repo ruleset (merge commits disallowed)
- `sync-public` CI job fails when `PUBLIC_REPO_TOKEN` is unset on tag or manual sync runs instead of exiting green with no sync
- `/continue-plan` HITL gate uses Ask questions with concrete options; typed "yes" is no longer the confirmation path

## [4.7.2] - 2026-07-25

### Fixed

- Public-sync dashboard allowlist guard skips when `scripts/public-sync.manifest` is absent (private-only file), so the public mirror CI stays green

## [4.7.1] - 2026-07-25

### Fixed

- Public sync allowlists `dashboard/**` so Mission Control sources reach the mirror with the CLI dashboard tests that import them
- Regression guard: `packages/cli/src/dashboard/public-sync-manifest-guard.test.ts` fails when synced dashboard tests depend on paths outside the allowlist

## [4.7.0] - 2026-07-25

Follows 4.5.1. Version 4.6.0 was withdrawn after release because it carried an unfinished dashboard; that number stays retired and is not reused. This release ships the completed Mission Control panel.

### Added

- `agent-kit dashboard` / `npm run dashboard` (`dashboard/start.mjs`): terminal counterpart to `/dashboard`; detach-starts Mission Control if needed, waits for HTTP 200, prints the URL, and opens the default browser
- Decision record: Mission Control actions are copy-only and name a paste destination (`.cursor/memory/decisions/2026-07-25_mission-control-copy-only-paste-destinations.md`), superseding the 2026-07-24 protocol-open record
- Mission Control plugin UX validation suite (`packages/cli/src/dashboard/plugin-ux-validation.test.ts`): narrow/mid layout media queries, reduced-motion, keyboard accordion/focus preservation, empty states, copy-only CTAs that name their paste destination, SSE+polling fallback, Cockpit anchors plus the More sections menu with no horizontal tab track, Cockpit order (Current mission → Monitor → Field Report → Checklist), nav/heading label parity, the space icon set, lifecycle visual keys, and hardening regressions (XSS helpers, read-only serve, loopback CORS)
- Mission Control Field Report renders `missionControl.attention` below Current mission and carries only what waits on a human reply: agent prompts awaiting an answer, external reviews awaiting triage, and the active handoff gate, each with a copy CTA and an empty state
- Mission Control Field Report source, agent prompts awaiting a reply: a transcript surfaces when its last agent-question tool call has no user entry after it, read from the project transcript store (30-day window, 60 files, 1 MB per file, 8 items rendered, `subagents/` transcripts ignored), with a copy action for the past-chat picker (`packages/cli/src/dashboard/field-report-prompts.test.ts`)
- Mission Control Field Report source, external reviews awaiting triage: a `.cursor/memory/plan-monitor-<slug>.md` report counts as triaged when it carries a triage heading or when a plan other than the reviewed plan names the report slug or the reviewed plan; untriaged reports copy the triage command with the report path (`packages/cli/src/dashboard/external-reports.test.ts`)
- Decision record: Mission Control Field Report source contract, covering both detection rules and the weaker signals rejected against real local data (`.cursor/memory/decisions/2026-07-25_mission-control-field-report-source-contract.md`)
- Shared inline SVG space-theme icon set with accessible names, used by the Cockpit section headings and the navigation, with no icon font, sprite fetch, or frontend dependency
- Static asset regression test (`packages/cli/src/dashboard/static-assets.test.ts`): every root-absolute `src`/`href` in the panel markup must resolve to a real file under `dashboard/`, so an asset URL cannot 404 silently
- Mission Control semantic snapshot model (`missionControl.now` / `activity` / `attention` / classified `plans`) in `dashboard/lib/semantic-model.mjs`, wired into `dashboard-data.mjs` (schema 1.2.0) with fixture tests
- Mission Control guard unit tests (config allowlist, git.files shape, static path lockdown, CORS, loopback bind); helpers in `dashboard/lib/guards.mjs`
- Local Agent Kit dashboard, branded **Mission Control** (`npm run start:dashboard`, port 3333), with live activity indicators, SSE heartbeat, process/terminal diffing, and responsive/a11y polish
- `/dashboard` command: starts `dashboard/serve.mjs` if port 3333 is free and opens Mission Control in Cursor Simple Browser; registered in the L0 inventory
- Mission Control git section lists staged/unstaged/untracked files with copy-only diff commands
- **Observability overhaul** in Mission Control: status bar with live system metrics, real-time activity feed with delta badges, clickable CTAs (plans, commands, agents, memory, terminals, git, health), SSE connectivity indicators, process health monitoring, terminal popups, git diff viewer, micro-animations, loading skeletons, and responsive layout
- Mission Control terminal list shows capped `lastOutput` previews from the snapshot payload
- Mission Control Processes section: Copy PID CTA per process row (no kill/restart)
- Mission Control Git section: bounded dirty `files[]` from `git status --short` (paths only), status badges, and copy-to-clipboard staged/unstaged `git diff` commands per file
- Error memory entry: public sync PR merge-blocked by ruleset and merge-commit method (`.cursor/memory/errors/2026-07-24_public-sync-pr-merge-blocked-ruleset.md`, private)
- Decision record: Mission Control local-only security posture (`.cursor/memory/decisions/2026-07-24_mission-control-local-only-security.md`)
- Repository personalization profile (`.cursor/context/personalization.json`, `.cursor/project-context.md`, `AGENTS.md`) with matching manifest packs and protected paths in `.cursor/agent-kit.json`
- `docs-repo` core skill and `cursor-skills-node` community skill
- DevOps scaffolding templates: `templates/CODEOWNERS` and GitLab CI templates for content, Node plus Docker, and frontend plus Firebase repositories

### Changed

- Mission Control Cockpit page drops the redundant page-level `Cockpit` section title; the primary nav link remains the name for that page
- External review chat prepares a visible paste for an interactive Claude run, while CI remains headless; the launcher uses `--permission-mode auto`
- `/start-project` and session readiness block only unresolved essential checks; non-essential provider confirmation remains advisory
- Mission Control actions are copy-only and name the destination that receives the paste: repo-relative paths go to the file picker (Cmd+P / Ctrl+P), slash commands to the chat input, chat references to the past-chat picker, and shell commands, PIDs, working directories, and commit shas to the terminal. No label, tooltip, aria-label, or confirmation claims a native editor open, and there are no Stage or Restart controls the panel cannot perform. The snapshot action contract carries `path` / `copy` types with `subject` and `pasteDestination`
- Mission Control navigation: four Cockpit anchors (Cockpit, Monitor, Field Report, Checklist) plus a More sections menu holding Plans, Activity, Agents, Skills, Commands, Health, Git, Memory, Terminals, and Processes with their counts, replacing the hamburger drawer and the horizontally scrolling tab track; the menu is keyboard operable, closes on Escape and on outside click, and returns focus to its trigger, and the narrow panel no longer shows a horizontal scrollbar
- Mission Control Cockpit sections read Current mission, Monitor, Field Report, then Checklist, each led by an icon from the shared set, with navigation labels that match the headings
- Mission Control Checklist owns plan-state items: parked plans, incomplete plans, and the non-essential readiness note moved out of Field Report and render next to the plan cards, and a note is dropped when its plan already renders as a card
- Mission Control Current mission card: Previous → Current → Next stepper with a segmented step progress bar, deriving previous from completed todo statuses (`previousTodo` in the semantic view model)
- Mission Control executing badge: green live pulse (`now-status-live`); remove redundant companion status dot; awaiting/idle stay distinct without color alone; reduced motion kills the pulse
- Mission Control Current mission meta: Mode and Updated demoted to discreet icon-led rows (inline SVG with accessible names and tooltips)
- Mission Control Checklist shows a plan card set (lifecycle status, `x of x` progress, datetime, Copy path) sorted executing then attention then mtime; the Plans section uses keyboard-accessible accordions with full todo lists (narrow: one open unless Shift-click or Multiple open)
- Mission Control Monitor feed renders the semantic `missionControl.activity` sequence (run-plan ticks, merges, staging, commits, plan progress) with copyable plan paths and commit shas; terminal/process churn stays in the Activity diagnostic section
- Mission Control Current mission panel reads `missionControl.now` (status text, plan, x of x, mode, current/next todo, last update) and refreshes from each SSE snapshot while preserving focus, scroll, and expanded agent rows
- Mission Control narrow plugin shell: single header transport/freshness signal, removed status-bar and metric-card chrome, demoted inventory behind secondary navigation, and tuned layout for ~360–520px Cursor panels
- Mission Control render hygiene: pause background polling only when SSE is not live; restore nav hairline active state; remove dead section-loading helpers; dedupe card-flash CSS
- Mission Control accessibility pass: `:focus-visible` rings on interactive controls, keyboard activation for plan/process/git rows, scoped `aria-live` updates, `prefers-reduced-motion` overrides, and improved muted text contrast
- Mission Control server binds `127.0.0.1` by default (`HOST` override), serves only `dashboard/` static assets, and applies localhost-only CORS
- Mission Control branding across the dashboard: SVG logo asset, page title, favicon, server banner, data-model description
- Active navigation item uses a 1px hairline border instead of a left accent bar, with reserved border space so the active state does not shift layout
- Dashboard snapshot generation caps terminal file reads (64 KB, 40 files) and process listings (50 entries), and reads git ahead/behind without shell fallbacks
- Registry rebuilds preserve curated non-L1 artifacts instead of silently dropping them
- Repository readiness plan triage note: verified CLI tests pass (86/86), residual A closed
- `/dashboard` open path: try in-IDE browser once, then clipboard + Simple Browser / external browser instructions (no retry loop on localhost crash)
- Mission Control snapshot allowlists config fields for the dashboard payload instead of exporting full nested onboarding/readiness objects

### Removed

- Mission Control header **Copy start** control (false-positive when Live but process label missing). Start from the terminal with `npm run dashboard` / `agent-kit dashboard`, or from chat with `/dashboard`

### Fixed

- Mission Control header logo and favicon render from a served response: the panel requested `/dashboard/logo.svg` while the static resolver already roots request paths at `dashboard/`, so the URL resolved to a nonexistent `dashboard/dashboard/logo.svg` and returned 404
- Mission Control More sections menu is no longer clipped by the `overflow: hidden` nav row that suppresses the horizontal scrollbar: the menu anchors with fixed positioning computed from the trigger rect and scrolls internally when the viewport is short
- Mission Control Cockpit anchors finish their scroll across a live refresh: a snapshot re-render used to restore the scroll position captured while the anchor was still travelling, leaving the reader part way to the section
- Mission Control terminal expand controls carry an accessible name that says which terminal they belong to
- Mission Control degrades a failed snapshot into empty panels: the server error payload now carries every collection the panel reads, so a data failure no longer surfaces as a render error
- `/dashboard` now daemonizes Mission Control so the server survives the agent shell, verifies liveness in a separate call, and treats browser connection errors as a dead-server signal
- Mission Control live refresh: expand `.cursor` watch coverage (readiness, agents, skills, commands), periodic SSE broadcast for non-file sources (git/terminals/processes), and resume poll on SSE silence so the panel no longer stays stale while transport shows Live
- Mission Control polling no longer fights SSE-driven renders while the stream is connected
- Mission Control a11y: keyboard-operable table rows, reduced-motion respect for animations, and less noisy live region announcements
- Mission Control dashboard server binds `127.0.0.1` by default, serves only `dashboard/` static files, and restricts CORS to localhost origins on the dashboard port
- Dashboard stayed on the loading pane: the `statusDot` element id shadowed the status helper, and the SSE handler set the loading flag before a debounced render that then bailed on that same flag
- Concurrent HTTP and SSE requests stacked synchronous snapshot child processes; `serve.mjs` now caches payloads for 2s, reuses in-flight generation, debounces watch broadcasts, and bounds generation with a timeout
- Background polling no longer wipes the rendered pane, and section selection is preserved across re-renders instead of resetting to Overview
- Render errors surface an inline failure state with escaped output instead of leaving the panel blank
- Mission Control terminal expand popup uses `data-terminal-id` listeners and DOM construction (no inline `onclick` with output content)
- Mission Control HTML: restore missing `</style>` close and fix activity-feed template join syntax
- Mission Control XSS: escape dynamic HTML, attributes, and JS string contexts in dashboard rendering (`escapeHtml`, `escapeAttr`, `escapeJsString`)
- Mission Control snapshot truncates terminal, process, and git metadata strings and caps terminal/process list sizes
- Mission Control change animations only on real deltas (section hash and metric diffs), not every poll/re-render
- Mission Control LIVE badge tracks transport state (SSE live, polling fallback, reconnecting with attempt count)
- Mission Control plan and memory copy paths are correct and consistent; every copy CTA shows a toast with clipboard-failure fallback

## [4.5.1] - 2026-07-24

### Fixed

- CI and tests made portable to the public mirror (root-scoped plans guard, dogfood fixture skip, L0 registry assertions that tolerate public-owned `registry.json` drift)
- Version manifests (`.cursor/agent-kit.json`, `.cursor-plugin/plugin.json`) kept in sync with package SemVer on release

### Changed

- `.gitignore`: ignore PKCS12/PFX and credential JSON patterns; ignore local readiness snapshot and `agent-kit.config.json`

## [4.5.0] - 2026-07-24

### Added

- Design contract and dogfood acceptance criteria for repository-readiness onboarding, including install-to-agent discovery handoff and the namespaced `/agent-kit-onboard` decision
- CLI readiness model, repository scanner, provider evidence, and portable snapshot contract for application and non-application repositories
- Idempotent safe-readiness fixes with dry-run evidence, merge-safe repository profiles, and versioned onboarding state
- Unified install, init, doctor, and status readiness workflow with canonical L0 inventory and version parity checks
- Namespaced `/agent-kit-onboard` readiness journey with managed legacy-command migration and resume-aware session guidance
- Evidence-based repository personalization with protected ownership metadata and prepared `/start-project` profile reuse
- Readiness integration scenarios, L0 inventory parity guards, prompts unit coverage, and ops/knowledge self-hosted dogfood fixture

### Changed

- Docs and installer brief: single readiness narrative around `/agent-kit-onboard`; skins and external review stay optional after essentials
- Legacy welcome-only `/onboard` completion semantics superseded by verified readiness (see memory decisions)
- Built-in workspace skins (Autopilot, Night Shift, Ghost Runner) now include thematic emojis in chat hints and CLI banners

## [4.4.7] - 2026-07-23

### Fixed

- CI: Biome format in `glob.test.ts` so tag CI can publish after 4.4.6 lint failure

## [4.4.6] - 2026-07-23

### Fixed

- CLI: stop blanket-protecting `.cursor/context/**` so L0 templates and `config.example.json` install; legacy manifest globs expand to session-only paths on install/update
- Launcher: missing external-review prompt tips and exits 0 (no hard error); commands prefight templates before claiming a review ran

### Added

- Onboard / run-plan: External Review Ask (opt-in after skin; exhaustion Ask Run now / Always / Not now) and hitl-ask-questions gates
- CLI: external plan review arm prefers `.cursor/scripts/` launcher, falls back to `scripts/`; `--force` one-shot bypass of config opt-in
- L0: ship external plan review artifacts (commands, templates, `config.example.json`, canonical launcher under `.cursor/scripts/`)
- Public sync: allowlist `.cursor/scripts/**` and `.cursor/context/config.example.json`

### Changed

- Launcher: `scripts/plan-external-review.sh` is a thin wrapper; canonical path is `.cursor/scripts/plan-external-review.sh`

### Docs

- ADR / guides: external plan review promoted to L0 (still opt-in); paths and `offerOnExhausted` / `--force` / exhaustion Ask documented in `docs/external-plan-review.md`, `docs/getting-started.md`, `docs/layers-spec.md`

## [4.4.5] - 2026-07-22

### Fixed

- CI: `sync-public` job installs pnpm and disables `setup-node` package-manager-cache so tag pushes after Actions v5 do not fail with `Unable to locate executable file: pnpm`

### Added

- Sync: after the public sync PR merges, create a public GitHub Release (`vX.Y.Z`) from CHANGELOG notes so the storefront Latest badge tracks the release (opt out with `PUBLIC_SYNC_CREATE_RELEASE=false`)

## [4.4.4] - 2026-07-22

### Changed

- CI: bump GitHub Actions to Node 24 runtimes (`actions/checkout@v5`, `actions/setup-node@v5`, `pnpm/action-setup@v5`) to clear Node 20 deprecation annotations; job toolchain stays on Node 20

## [4.4.3] - 2026-07-22

### Docs

- README: Features table covering plans/HITL, handoff, run modes, git spine, memory loop, workspace skins, external plan review, packs, and output hygiene; Docs table links skins + external plan review
- Getting started: workspace skins subsection and onboard/continue-plan/run-plan skin defaults

### Fixed

- CLI: `resolve.test.ts` execFile mock callback arity (offline path) so `tsc --noEmit` passes in CI after 4.4.2

## [4.4.2] - 2026-07-22

### Added

- Hooks: `sessionStart` (`session-plan-guard.py`) tips when `dogfood/README.md` lists unprocessed inbox files (no watchers; consumers without `dogfood/` unchanged)
- Dogfood: private analysis surface with inbox contract (naming, index, ingest ritual); sessionStart surfaces unprocessed index entries

### Fixed

- CLI: auto-refresh remote registry cache on every resolve that reuses `~/.cache/agent-kit/registry/*` so new L0 artifacts (e.g. `onboard.md`) appear without requiring `--refresh`; offline/fetch failures still keep the existing cache

### Docs

- Update repository boundaries to document dogfood/ as private analysis folder
- Document stale remote cache missing L0 onboard error in .cursor/memory/errors/

## [4.4.1] - 2026-07-22

### Fixed

- CLI: Biome lint/format on `skin-banners` unit test and related `init`/`prompts` format drift (non-null assertions blocked CI `build` after `v4.4.0`, which skipped `publish-npm` and `sync-public`)

## [4.4.0] - 2026-07-21

### Added

- Skins: built-in packs `autopilot`, `night-shift`, and `ghost-runner` under `registry/skins/core/` (schema in `registry/schemas/skin-pack.json`; index in `registry/skins/core/index.json`)
- Skins: mode-aware chat chrome integration in `/continue-plan` and `/run-plan` commands; workspace skin configuration reading from `.cursor/context/config.json` with built-in pack fallbacks
- CLI: `agent-kit run-plan` tick banners from `workspaceSkin.modes["cli-run-plan"]` (default `ghost-runner`); loads `registry/skins/core/<id>/skin.json`, kolorist-only coloring, fail-soft to plain logs when the skin file is missing
- Docs: `docs/skins-contract.md` workspace skins schema, mode defaults, acceptance rules, and hygiene boundary; `workspaceSkin` keys in `.cursor/context/config.example.json`
- Commands: `/onboard` Ask questions workspace skin pick (Keep mode defaults / Autopilot / Night Shift / Ghost Runner / Skip); merges `workspaceSkin` into `.cursor/context/config.json` without wiping other keys; already-onboarded menu includes `Change workspace skin`
- CLI: `agent-kit init` wizard optional clack select for the same skin preference; writes `workspaceSkin` into `.cursor/context/config.json` (merge-safe)
- Docs: `docs/public-launch-announcement.md` copy-paste public launch text; indexed from `docs/README.md` and linked from `docs/public-launch.md`
- Docs: `docs/creating-skins.md` skin pack format, placement, contribute checklist; indexed from `docs/README.md`, `docs/CONTRIBUTING.md`, and `docs/contribute-upstream.md`

### Changed

- Rules: enhanced `ux-tone.mdc` with workspace skin chrome guidance and HITL confirmation hygiene (skins affect chat tone only, never confirmation options)
- Rules: `hitl-ask-questions` `/onboard` gate lists workspace skin pick and `Change workspace skin`
- Docs/meta: product identity says HITL framework (not developer bootstrapper) in `docs/README.md`, `docs/CONTRIBUTING.md`, root + CLI `package.json`, CLI banner, and `docs/cursor-native-audit.md` plugin description row
- Docs: renamed launch copy from channel-specific `public-launch-whatsapp.md` to channel-agnostic `public-launch-announcement.md`
- Docs: storefront claims for `/onboard` and `/start-project` match Ask questions + chat fallback, HITL gates, and Context Guardian wording (README, getting-started, bootstrap)
- Sync: public sync PRs get a semantic body (Summary + CHANGELOG release notes + source SHA) and auto-merge by default (`gh pr merge --auto`); opt out with `PUBLIC_SYNC_AUTO_MERGE=false`
- Docs: `/git-prod` requires annotated `vX.Y.Z` tag push after private `main` (triggers `publish-npm` + `sync-public`); public sync auto-merge documented in checklist and repository boundaries
- Sync: `scripts/sync-public.mjs` runs git via `execFileSync` argv arrays (no shell-string interpolation for branch/remote/url/message)
- Docs: consumer install notes version pin for unpinned `npx @dadado/agent-kit-cli` (README, install.md, getting-started)
- Docs: plan execution security note (`cursor-agent --sandbox disabled` access; registry trust model for external contributions) in getting-started and repository-boundaries

## [4.3.0] - 2026-07-20

### Added

- Commands: `/onboard` first-session welcome (Ask questions, `onboarded` marker in `.cursor/context/config.json`); bridges to `/start-project` without writing plan files; registered as L0

### Changed

- CLI: post-install Next block points at `/onboard` (then `/start-project` when you have a goal); `install.md` §6 / `install-prompt.md` / README brief align
- Hooks: `sessionStart` nudges `/onboard` when L0 is present and `onboarded` is not true (context only; no Ask questions from the hook)

## [4.2.4] - 2026-07-20

### Added

- Docs: `install-prompt.md` single source of truth for the pasteable Cursor installer brief (README embeds the same text; blank projects can fetch the raw URL)
- Sync: `install-prompt.md` on the public sync allowlist so consumers can fetch the raw URL after `/git-prod` mirror sync

### Changed

- Docs: consumer Install CTA is pasteable Cursor agent brief + single-line `npx @dadado/agent-kit-cli install`; factory / monorepo `pnpm --filter` install lives in CONTRIBUTING only (storefront vs factory)
- Install: Port B requires absolute workspace-root confirmation via Ask questions, prefers CLI when Node/npx exists, and accepts entry via attached `install.md` or `install-prompt.md`; Preference section keeps consumer fences one executable line each (no `#` comments inside fences)
- CLI: `install` logs absolute project root before writing and prints a post-install Next block (`/start-project`, `agent-kit status`); `init` exit path mirrors the Next block

## [4.2.3] - 2026-07-20

### Fixed

- Sync: remove stale `dadado` entry from `scripts/public-sync.denylist` so `@dadado/agent-kit-cli` docs and package metadata pass the public sync content guard (CI `sync-public` failed on tag `v4.2.2`)

## [4.2.2] - 2026-07-20

### Added

- Rules: always-applied L0 `hitl-ask-questions.mdc` (AskQuestion-first for all kit HITL gates; chat fallback; CLI clack exception)
- Decision: optional external plan review via Claude Code (opt-in config, post-hoc monitoring, no HITL interference)
- Templates: plan monitor template and external review prompt for Claude Code integration (.cursor/context/templates/plan-monitor.md, plan-external-review-prompt.md)
- Scripts / commands: opt-in external plan review launcher (`scripts/plan-external-review.sh`, `/plan-external-review`); Claude Code post-exhaustion arm; no-op if disabled or `claude` missing
- Command: `/plan-review-triage` for processing Claude monitor residuals with Ask questions (write residuals plan / fix nits only / ack and stop); cross-linked from `/plan-external-review` and `/run-plan`
- CLI: `agent-kit run-plan` arms `scripts/plan-external-review.sh` when the loop stops on plan exhausted (opt-in / missing `claude` stay in the script; tips do not fail the loop)
- Docs: `docs/external-plan-review.md` guide covering setup, workflow, configuration options, and triage guidelines for dual-agent plan validation
- Docs: npm publish HITL checklist for `@dadado/agent-kit-cli` (`docs/npm-publish-checklist.md`; linked from repository boundaries)
- Security: external PR threat model section in `docs/public-launch.md` covering contributor fork PRs, workflow protection, dependency confusion, and maintainer review guidance

### Changed

- Rules: `hitl-ask-questions` chat fallback documents numbered list + typed "Other"; tip notes empirical model gaps (Auto / Grok 4.5) with memory decision link
- Commands: `/run-plan` tick close documents optional external plan review after exhaustion (not a Cursor `stop` hook; never steals `/git-prod` HITL); `/plan-external-review` notes the wired exhausted path
- Commands / install / onboarding: Ask questions for confirmations (install Port B, context-guardian, continue-plan, git-prod, run-plan risk, handoff preference); bootstrap + getting-started aligned
- Install.md: Ask questions wired for all four residual gates (registry URL/ref, git hooks install, nested agent-kit/ migration, structure-already-existed confirmation)
- Commands: `/continue-plan` multi-plan picker when multiple resumable plans exist; Ask questions for plan selection and next to-do confirmation
- Commands: `/start-project` always creates a plan (Broad Intake Review, park prior active plan, Ask questions for Gate A/B); no continue-vs-new; resume via `/continue-plan`
- Rules / hooks: mirrored always-create-plan + Broad Intake + Ask questions HITL across all surfaces (cursor-plan-handoff, session-plan-guard.py, plan-routine, docs)
- Memory: supersede start-project two-gates decision (2026-07-20 always-create-plan + Broad Intake + Ask questions; park prior plan; no continue-vs-new)
- Docs: consolidated overlapping topology/cutover docs with `topology-private-public.md` as SoT and short pointers from other docs
- **Breaking (npm):** CLI package renamed from `@agent-kit/cli` to `@dadado/agent-kit-cli` (publish under maintainer npm scope `@dadado`)

### Fixed

- Docs: drift/coherence inventories no longer hardcode stale product version `3.5.1` (point to `package.json`)
- Memory: loop-review mandate addendum (continuous monitoring stays human HITL, not silent agent cancel); Decisions index lists the mandate
- Docs: Phase B topology status marked COMPLETE; cursor-native-audit product version aligned to 4.2.1

## [4.2.1] - 2026-07-19

### Fixed

- Sync: append-only public sync preserves public-owned `registry/**` across allowlist replace (Phase B SoT no longer wiped when excluded from the private→public manifest)

### Changed

- Docs: topology + boundaries updated for Phase B invariant (sync preserves public-owned registry; private remains factory for CLI/sync/dogfood even after public storefront + registry SoT)

## [4.2.0] - 2026-07-19

### Fixed

- Docs: root README maintainers section no longer claims "this repo is agent-kit-dev" (false on the public mirror after sync); names private factory vs public storefront + registry SoT (Phase B)

### Changed

- Docs: Phase B phase5 leak audit + public-URL install dogfood (2026-07-19) - Guard public tree pass; `node scripts/sync-public.mjs --dry-run` exit 0 (no session/secret paths; no `registry/**`; `.cursor/hooks.json` in set); smoke `install`/`update`/`status` against `https://github.com/agent-kit-startup/agent-kit@main` (24 L0 files); contribute gate rejects `.cursor/HANDOFF.md`. Gap: `@agent-kit/cli` not yet on npm (`npx` 404); documented checkout + `--url` path in README / getting-started / bootstrap
- Sync: Phase B cutover - `scripts/public-sync.manifest` no longer mirrors `registry/**` from private (include removed, `!registry/**` exclude); public repo is SoT for registry
- Contribute: Phase B cutover - contribution surfaces now point to public-first registry flow (public repo is canonical; CLI instructions use `--base main`)
- Docs: Phase B final pre-freeze public mirror recorded (private `9f6c717` → public PR #8; registry still in sync allowlist)
- Docs: Registry freeze messaging - private registry edits will soon stop publishing; prepare for Phase B cutover to public-canonical registry

## [4.1.0] - 2026-07-19

### Added

- CLI: `agent-kit run-plan` headless continuous plan runner (fresh agent per tick, `LOOP_TICK_RESULT` contract, stop file / max-ticks / no-progress guards); pluggable backend (`cursor-agent` default, `claude` reserved)
- Commands: `/run-plan` unifies continuous plan execution; strategy auto-selected (orchestrated workers, in-session loop, or headless `agent-kit run-plan`)
- Registry: expanded artifacts[] from ~17→50 entries with cursor-skills-* community skills (12 new) and checklist-n8n support
- Domain packs: DevOps templates (CODEOWNERS, GitLab CI variants for Docker/Firebase/content)
- Domain packs: engineering-architecture templates (ADR, task-brief)
- Domain packs: context-management template (context-pack)
- Docs: contributor quickstart section in CONTRIBUTING.md with skill placement and testing workflow; worktree isolation note for headless plan execution; secrets hook scope clarification
- Docs: ops/docs audit follow-ups (Phase 5) - contributor workflow improvements, git worktree isolation notes, pre-commit hook scope clarification

### Removed

- Registry: four `cursor-skills-*` mirror skills (json/n8n/prompts/sql) deduped into their canonical counterparts; `checklist-n8n.md` moved into `n8n-workflows`

### Fixed

- CLI: `guessRegistryPath` narrows the legacy flat skill id before `path.posix.join` so `pnpm typecheck` passes under strict indexed access
- Security: replaced shell-interpolated git commit in `scripts/sync-public.mjs` with `execFileSync` to prevent command injection

### Changed

- Security: bump monorepo devDependencies to clear pnpm audit critical/high (turbo >=2.9.14, vitest >=3.2.6, vite >=7.3.5 for the CLI test toolchain)

- Release: root and `packages/cli` `package.json` versions aligned to closed CHANGELOG SemVer (`4.0.1`); `/git-prod` must bump both when closing a release (see `autogit/gitupdate.md`)
- CI: run `pnpm typecheck` between lint and test in the build job
- Docs: skill-to-agent routing one-liners on community skills (`n8n-workflows`, `sql-postgres`, `prompts-markdown`, `json-data-config`) stating skill-first in the main window vs the matching demoted Task subagent, with `docs-repo` and `security-reviewer` routing notes; `/git-staging`, `/git-prod`, `/handoff` now state they run in the main window and are not Task-dispatched by default
- Commands: `/run-plan-loop` and `/run-plan-orchestrated` deprecated to thin aliases of `/run-plan`; tick contract lives in one place (`run-plan.md`)
- Scripts: `scripts/plan-loop.sh` is a thin wrapper that forwards to `agent-kit run-plan`
- Docs: README usage, getting-started, plan-routine, install.md, migrate-consumer, layers-spec updated for the single continuous command
- Registry: `build-registry.mjs` fails on duplicate skill ids and preserves hand-curated L0 artifacts across rebuilds
- Docs: CONTRIBUTING documents two contribution paths (improve existing skill vs new skill id)
- Domain packs: consolidated pack.json for devops/cybersec/engineering-architecture/context-management with expanded skill sets
- Registry: community skills count increased from 7→19 to include cursor-skills-* collection
- Security: git-secrets-safety rule dual placement (L0 + cybersec pack)
- Docs: updated domain-packs.md and layers-spec.md for Phase 4 consolidation
- CLI: L0/install types updated to support expanded domain pack structure
- Schemas: agent-kit.pack.schema.json updated for enhanced pack configurations

## [4.0.1] - 2026-07-19

### Fixed

- CLI: Biome format in `handoff.ts` pending todo spread (unblocks CI lint and public sync after v4.0.0).

## [4.0.0] - 2026-07-19

### Added

- Docs: three-layer cheat sheet (local scratch / private factory / public storefront) in `docs/repository-boundaries.md`, linked from root README and docs index.
- Skills: translated community and core skills to English (n8n-workflows, json-data-config, clickup, ux-message-flows, prompts-markdown, clean-code, sql-postgres) with registry mirrors updated.

### Fixed

- Public sync allowlist includes `.cursor/hooks.json` (sibling of `.cursor/hooks/**`). Without it, consumer `agent-kit install` from public `main` warned `Missing in registry` and skipped Cursor-native hook wiring.
- `/start-project` HITL: two gates (approve plan file, then approve first unit); active HANDOFF asks continue vs start new; goal-in-same-message is not execute permission. Aligned `/continue-plan`, `sessionStart` hard rules, `cursor-plan-handoff`, `plan-routine`, getting-started, README.

### Changed

- **Breaking:** L1 pack ids renamed to English: `gestao-projeto` → `project-management`, `gestao-contexto` → `context-management`, `engenharia-arquitetura` → `engineering-architecture` (dirs + `registry/packs/index.json` + regenerated `registry/registry.json` + CLI `DOMAIN_PACK_IDS`). Update consumer manifests that still list the old ids.
- Docs inventories refreshed post EN sweep: `coherence-inventory`, `drift-inventory`, `cursor-native-audit` aligned to 3.5.x release notes, 10 commands, EN pack ids, and Phase B cutover (removed stale EN-thesis / Fase labels).
- CHANGELOG header translated to English (body history unchanged).
- Public surface EN sweep close: `HANDOFF.md.example`, context templates, `cursor-handoff` messages, `.cursor/hooks/**` user strings, and sync-allowlisted residue translated; optional PT blurb kept only in `docs/github-about.md`.
- Root/docs and CLI user-facing strings: `adicionar-skills.md` renamed to `add-skills.md` (EN body); `categories.md`, `install.md` comments, `docs/repository-boundaries.md` flow section, and related docs residue translated; CLI prompts in `prompts.ts`, `handoff.ts`, `init.ts`.
- Stack rules under `.cursor/rules/cursor-skills-*.mdc`: remaining Portuguese bodies translated to English (api, clickup, devops, groovy, integrations, json, mobile, n8n, node, php, prompts, python, sql, testing, webdesign); frontmatter globs preserved. `general` and `git-workflow` were already EN.
- Agents under `.cursor/agents/`: bodies translated to English; `testes-roteiros` renamed to `test-suites` (pack + regenerated `registry/registry.json`); docs inventories updated.
- Public sync PR heads use semantic names (`sync/vX.Y.Z-<shortsha>`) instead of `sync/private-<run_id>`; re-runs update the same head and close superseded `sync/*` PRs. CI no longer overrides `PUBLIC_SYNC_BRANCH`.
- Public `Protect main` ruleset: Repository Admin bypass (`always`) so solo maintainer can merge sync PRs without a second reviewer (avoids self-approval deadlock).

## [3.5.1] - 2026-07-19

### Added

- `pre-push` authorized prod path: `ALLOW_MAIN_PUSH=1 git push origin main` (keeps the hook on; preferred over `--no-verify` for `/git-prod`). Documented in `git-hooks/README.md` and `autogit/gitupdate.md`.

### Changed

- Docs inventories (`coherence-inventory`, `drift-inventory`) and `git-autogit` agent aligned to English command names; legacy homolog alias references removed from live surfaces.

## [3.5.0] - 2026-07-19

### Adicionado

- Guardas de hook `git-hooks/pre-commit` e `git-hooks/pre-push`: bloqueiam commit e push direto em `main`/`master`; `git-hooks/README.md` documenta instalação e o override pontual (`--no-verify`).
- **Native Cursor hooks (L0):** `.cursor/hooks.json` + `.cursor/hooks/agent/` (`sessionStart` injeta HANDOFF + hard rules; `preCompact` avisa handoff). Soft rules sozinhas não bastavam no dogfood. Documentado em `docs/layers-spec.md`, `docs/getting-started.md`, `docs/bootstrap.md`.

### Alterado

- Native hooks: removed `stop` follow-up (`stop-phase-guard.py`) so `/git-staging` / `/git-prod` HITL is not interrupted; keep `sessionStart` + `preCompact`. Session hard rules note that HITL slash commands keep the turn.
- Orchestrated routing: worker signal → `subagent_type` table and fallback in `/run-plan-orchestrated`; optional plan todo `worker_type` in `autogit/plan-routine.md` and plan template.
- Agent install orphans: `docs-repo` agent added to L1 `engenharia-arquitetura` (skill + agent, clean-code pattern); `git-autogit` and thin stack agents (`json-guardian`, `prompts-agents`, `n8n-workflows`, `sql-schema`) documented as dogfood-only / skill-first in `docs/domain-packs.md` and `docs/coherence-inventory.md`. Registry regenerated.
- README: reescrito para versão lean em inglês (~54 linhas), focado no valor principal (contexto persistente + git seguro) e fluxo básico, removendo detalhes internos para aumentar adesão inicial.
- Docs sweep: command names and CLI examples aligned to English (`/start-project`, `/continue-plan`, `agent-kit`, pack ids like `context-management`) across `docs/`, `add-skills.md`, and `.cursor/context/templates/plan.md`.
- Modo manual endurecido: `/start-project` e `/continue-plan` (e rules `cursor-plan-handoff` / `context-guardian`) param após uma fase e não dispensam perguntas de contexto. Multi-fase na mesma janela só via `/run-plan-loop` ou `/run-plan-orchestrated`.
- README: abertura ampliada de "memória de contexto + git seguro" para o escopo real - harness do workflow completo (bootstrap personalizado, plano → execução, integração de PM/automação/infra e DevOps staging-first estruturado que faz os agentes lerem o estado real do projeto). "Why you'd want it" ganha bullets de loop completo e DevOps; produção segue exigindo confirmação.
- Anti-slop: política que elimina o caractere travessão (em dash) de mensagens de commit, textos e docs, mantendo-o apenas em citação literal obrigatória. Novo padrão no skill `clean-code` e reforço nas rules `agent-output-hygiene`, `docs-professional-standard` e `ux-tone`. Scrub aplicado nas rules, skills e docs de face (README, CHANGELOG, `install.md`, `docs/`).
- Spine DevOps reforçado nas rules `cursor-skills-devops` e `cursor-skills-git-workflow`: staging-first (nunca trabalhar em `main`), auditoria first-parent do `main` e poda de branch legada.
- CHANGELOG: links de comparação de versões atualizados (faltavam 3.2.0 a 3.4.0 e o `[Unreleased]` apontava para uma tag antiga).

### Removido

- Branch legada `homologacao` (local e remotos): migrada para `staging`.

## [3.4.0] - 2026-07-19

### Alterado

- README: reescrito em voz de produto para leitor externo - abre pela dor (perder contexto em chats longos), explica handoff/plano/staging→prod em linguagem comum e remove jargão interno do texto (L0, Core Pack, hygiene, spine); tabela de docs descreve cada guia pelo conteúdo.
- `docs/getting-started.md`: reescrito full em voz de produto - install, tabela de comandos em linguagem comum, "a normal day" e seção separada para quem desenvolve o kit.
- `docs/bootstrap.md`: reescrito full - abre pelo layout que o install gera (não pelo anti-pattern); passos de install/update/migração em linguagem comum.
- `docs/domain-packs.md`: reescrito full - explica o que é um pack e para que serve, tabela "what it adds / good for", sem jargão de fase.
- `docs/layers-spec.md` e `docs/agent-kit-manifest.md`: mantêm o modelo L0–L3 (docs de maintainer), mas ganham abertura em linguagem simples e perdem referências de sessão ("Phase 0", "fleet migration", "drift denominator", "f1-/f2-/f6-", seções de "Acceptance").
- `docs/public-launch.md`: checklist marca ruleset de `main` do repositório público como ativo.

## [3.3.1] - 2026-07-18

### Alterado

- README: rewrite slim em inglês - pitch HITL, install L0, fluxo, CLI lifecycle e links; remove inventário de stack (ClickUp/n8n/SQL…) e seção PT duplicada; L0 alinhado a `packages/cli/src/lifecycle/l0.ts`.
- `docs/github-about.md`: Description alinhada à tese HITL (deixa de usar “developer bootstrapper”).
- `docs/public-launch.md` e `docs/repository-boundaries.md`: `PUBLIC_REPO_TOKEN` documenta também `Workflows: write` (sync com `.github/workflows/`).

## [3.3.0] - 2026-07-18

### Alterado

- README: abertura reescrita em voz de produto (princípios HITL, estrutura, hygiene, core vs stack) - remove tabela de posicionamento interno e link para checklist de ops.
- Sync público: `install.md`, `categories.md`, `add-skills.md` e `HANDOFF.md.example` incluídos no manifest - README público os referencia (links quebravam no espelho).
- Política do repositório público: sync passa a abrir PR contra `main` por padrão; CI usa `PUBLIC_REPO_TOKEN`; `main` permanece como única branch longa e recebe ruleset com review + check `build`.
- `docs/CONTRIBUTING.md` e `docs/cursor-3-features.md`: guideline de tooling Cursor-native reescrita em termos genéricos (sem citar gateway específico).
- Hygiene no conjunto público: `docs/review-camadas.md` sem nome de org privada, números de PR e ids de sessão; `docs/cursor-native-audit.md` e `docs/public-launch.md` sem referências a paths privados (`.cursor/plans/`, `.cursor/memory/`); denylist do sync ganha `\bWAM\b` e `\bSofia\b` (guard estrutural).

### Removido

- `docs/CONTRIBUTING.md`: seção **GitHub CLI (`gh`)** - troubleshooting de autenticação local (PAT fine-grained, keyring da máquina) não é guideline de contribuição; conteúdo já coberto em `.cursor/memory/errors/` e `autogit/gitupdate.md` (troubleshooting).

## [3.2.0] - 2026-07-17

### Adicionado

- Runbook genérico de migração consumer: `docs/migrate-consumer.md` (`YOUR_PROJECT`; manifest + `update` preserva L3; loop/orquestrado).
- Frota de consumers migrada (`f4-migrar-frota`): nested `agent-kit/` removido; manifests v3.0.0; L3 preservado (inventário anonimizado em `docs/drift-inventory.md`).
- CLI `agent-kit contribute`: detecta drift/novos artefatos, gate anti-slop/hygiene, `--write` para checkout local + corpo de PR sugerido (`docs/contribute-upstream.md`).
- Coerência interna (`f6`): skills SoT no registry (incl. `json-data-config`, `prompts-markdown`, `ux-message-flows`); merge `code-deslop` → `clean-code` e `clickup-project-mgmt` → `clickup`; workspace só via `agent-kit update`; inventário atualizado.
- Repo público (`f6`): README EN com tese HITL; `docs/public-launch.md` go/no-go; `sync-public.mjs` default **append-only** (`--force-snapshot` escape hatch).
- Topologia Fase 7 (`f7-topologia-repos`): `docs/topology-private-public.md` - Phase A mirror vs Phase B registry canônico no público; cutover e promote runbook; boundaries/CONTRIBUTING alinhados.
- Marketplace (`f7-marketplace`): skills com `version`/`category` no frontmatter; builder → `registry.json`; `docs/marketplace.md` + gate em CONTRIBUTING; plugin.json alinhado à tese HITL.
- MCP pago (`f7-mcp-pago`): spec Release 2 em doc privado (valor vs registry grátis, tiers, infra, gate de implementação).
- Review camadas (`review-camadas`): `docs/review-camadas.md` - pass HITL/gates; residuals só ops.
- Bootstrap sem cópia de pasta: `docs/bootstrap.md`; `install.md` / README / getting-started apontam para `agent-kit install` (L0 + `autogit/` + manifest); L0 passa a incluir `autogit/gitupdate.md` e `autogit/plan-routine.md`.
- CLI lifecycle: `agent-kit install` / `update` / `diff` (com `add`/`status` alinhados) contra registry local ou cache remoto; `update` e cópias respeitam paths L3 em `protected` / `overrides` do manifest.
- `docs/drift-inventory.md`: inventário de drift entre workspaces (cópias `agent-kit/`, contagens, candidatos L0, artefatos L3 e órfãos a promover).
- `docs/layers-spec.md`: spec das camadas L0–L3 (precedência, nomenclatura, lista L0, packs L1, limites L2/L3).
- Comando **`/executar-plano-loop`**: execução contínua do plano com update de status nos to-dos a cada tick, HANDOFF e `/git-staging` automático (nunca `/git-prod` no loop).
- Comando **`/executar-plano-orquestrado`**: janela principal magra + workers (Task); contrato de summary; staging automático; fallback para loop/manual se não houver subagentes; L0 no CLI (`packages/cli/src/lifecycle/l0.ts`).
- Template de plano **`.cursor/context/templates/plan.md`** com budget de contexto por to-do (`read_scope`, `worker_contract`, `max_ticks`); `autogit/plan-routine.md` e rule `cursor-plan-handoff` documentam os campos.
- Manifest de distribuição **`.cursor/agent-kit.json`**: schema JSON (`schemas/agent-kit.manifest.schema.json`), doc (`docs/agent-kit-manifest.md`), parser/tipos no CLI, dogfood neste repo; `agent-kit status` mostra manifest + profile.
- Domain packs L1 (`registry/packs/*/pack.json` + `docs/domain-packs.md`): membership dos 7 packs (`cybersec`, `devops`, `engenharia-arquitetura`, `clean-code`, `gestao-projeto`, `gestao-contexto`, `quality`); schema `schemas/agent-kit.pack.schema.json`.
- Registry **schemaVersion 2**: `registry/registry.json` passa a listar `packs` e `artifacts` (rules/agents/commands/hooks via packs); `node scripts/build-registry.mjs`; `agent-kit add` instala skill ou pack (`--skill`/`--pack` se id colidir).

### Alterado

- Hygiene: origem de sessão ≠ caso de uso do produto; dogfood canônico = este monorepo; docs de migrate/drift/bootstrap sem nomes de consumer; decisão `2026-07-17_session-origin-not-product-usecase`.
- `docs/drift-inventory.md` / `docs/bootstrap.md`: piloto = dogfood no SoT; migrate-consumer = runbook genérico.
- `agent-kit update` deixa de regenerar só pelo wizard profile: sincroniza L0/packs/skills a partir do manifest e do registry.
- `docs/getting-started.md`: tabela de comandos com `install` / `diff` / lifecycle L3.
- Decisão em `.cursor/memory/decisions/`: título e arquivo renomeados para *framework HITL (contra autonomia sem revisão)* - remove termo transitório do posicionamento do produto; índice e referência histórica no CHANGELOG alinhados.
- `docs/README.md`: links para inventário de drift e spec de camadas.
- `autogit/plan-routine.md` e rule `cursor-plan-handoff.mdc`: plano primeiro; três modos (manual / loop / orquestrado); placar de status no frontmatter.
- `docs/getting-started.md`, `docs/layers-spec.md`, `docs/coherence-inventory.md`: documentam o loop no core.

### Corrigido

- Sync público: spec de pricing (doc privado) excluída do manifest até decisão de publicação; links públicos ajustados.
- Segurança (CLI): registry remoto valida `url`/`ref` antes do `git clone` - só `https://`, rejeita transportes que executam comando (`ext::`, `file://`, `ssh`) e argument injection (`-...`); subprocessos git rodam com `GIT_ALLOW_PROTOCOL=https`. Fecha o vetor de RCE via `registry.url` em `.cursor/agent-kit.json` de projeto não confiável.
- Sync público: `sync-public.mjs` ganha guard de **conteúdo** além do allowlist de paths - bloqueia shapes de secret (AWS, PAT, private key, Slack) e termos de denylist privada (`scripts/public-sync.denylist`, fora do manifest público; override via `PUBLIC_SYNC_DENYLIST`).
- `docs/drift-inventory.md`: inventário totalmente anonimizado (workspaces → `consumer-N`, artefatos L3 → exemplos genéricos); nenhum nome de consumer privado no conjunto sincronizado ao público.
- CI: contexto `secrets` não é permitido em `if` de job - jobs `sync-public` e `publish-npm` agora condicionam só por ref/evento e os steps pulam com aviso quando `PUBLIC_REPO_URL` / `NPM_TOKEN` não estão configurados (o `workflow_dispatch` falhava com HTTP 422).
- `scripts/trigger-public-sync-after-prod.sh`: aceita remotes GitHub com alias SSH (ex.: `git@github-agent-kit:owner/repo.git`), não só URLs `github.com`.

---

## [3.1.0] - 2026-07-14

### Alterado

- **Staging-first:** `git staging` → `origin/staging` passa a ser o comando/branch canônico do spine DevOps; `git homolog` / `homologacao` viram sinônimos legados. Branch `staging` criada no origin a partir de `homologacao`. Atualizados: `autogit/gitupdate.md` (prompts "git staging" e "git prod" com fechamento de release no CHANGELOG e passo de sync público), `autogit/plan-routine.md`, rules (`cursor-skills-git-workflow`, `cursor-skills-general`, `cursor-skills-devops`, `cursor-skills-clickup`), commands (`git-staging` principal, `git-homolog` legado, `git-prod`), agents (`git-autogit`, `clickup-tasks`), skill core `git-workflow`, README, `install.md`, `cursor-handoff`, docs (`repository-boundaries`, `getting-started`, `cursor-3-features`, `coherence-inventory`) e CLI (detecção de branch `staging`, labels e textos de handoff; valor interno `homolog-prod` mantido por compatibilidade). Decisão registrada em `.cursor/memory/decisions/2026-07-14_staging-first-branch-rename.md`.

### Adicionado

- `docs/cursor-native-audit.md`: auditoria Cursor-native (plugin, rule modes, shell hooks, gaps `hooks.json`, VS Code/Windsurf).
- `docs/coherence-inventory.md`: inventário Fase 1 - classificação core | stack | merge de rules, skills, hooks, agents e commands.

### Alterado

- `.cursor/rules/ux-tone.mdc`: frontmatter YAML (`alwaysApply: true`) para carregamento consistente no Cursor.
- `docs/README.md`: links para cursor-native audit e coherence inventory.
- **Identidade do projeto atualizada**: nova descrição unificada - "Developer bootstrapper for AI-assisted IDEs" - propagada para README, `package.json` (root + CLI), `plugin.json`, `docs/github-about.md`, CLI meta, e todas as docs (`getting-started`, `creating-skills`, `cursor-3-features`, `CONTRIBUTING`, `repository-boundaries`, `templates/*/README`). README reestruturado: "Why v3" substituído por "What it does" (understand → generate → maintain context) e "Key features".

### Corrigido

- `packages/cli/src/utils/logger.ts`: import nomeado de `kolorist` (ESM sem `default`) para compatibilidade com Node 20+ ao executar a CLI.

### Adicionado

- `scripts/trigger-public-sync-after-prod.sh` e script npm `pnpm git:trigger-public-sync`: após `git prod`, disparam `workflow_dispatch` do CI no `origin` (`sync_public=true`, ref `main`) quando existe remote `public` no GitHub; integrado ao passo 13 de `autogit/gitupdate.md`, `.cursor/commands/git-prod.md`, regra `cursor-skills-git-workflow.mdc` e agente `git-autogit.md`. Arquivo incluído no `public-sync.manifest`.
- `docs/repository-boundaries.md`: English doc - local × Git × npm table; CI blocks tracking `HANDOFF.md` and `*.plan.md` under `.cursor/plans/`; private vs public mirror and sync manifest (see file for current setup).
- Passo **Guard public tree** em `.github/workflows/ci.yml`.
- `scripts/sync-public.mjs` e `scripts/public-sync.manifest`: sync por allowlist para repositório público espelho.
- Jobs CI **sync-public** (tag `v*` ou `workflow_dispatch`) e **publish-npm** (tag `v*`), ativos apenas quando os secrets `PUBLIC_REPO_URL` e `NPM_TOKEN` estiverem configurados.
- `docs/github-about.md`: texto de About para o repositório GitHub (description + topics).
- Core skills (5) incluídos em `registry/registry.json` (antes só tinha community).
- `init` e `update`: quando `registry/registry.json` existe no projeto, instalam automaticamente as skills core selecionadas no profile em `.cursor/skills/` (`installSkillsByIds` em `registry/install.ts`).
- Regra `.cursor/rules/memory-loop.mdc`, layout `.cursor/memory/` (`errors/`, `decisions/`, `_index.md`) e subagente `memory-extractor` para consolidar aprendizados entre sessões.
- **`agent-kit handoff`:** lê plano ativo em `.cursor/plans/`, grava `.cursor/HANDOFF.md` com progresso, to-dos e rotinas sugeridas; se existir `.cursor/agent-kit.config.json`, usa workflow Git e ferramentas de gestão de projeto do perfil (senão sugere PR/MR genérico).
- Scanner CLI: metadados por provedor Git (`GIT_PLATFORM_META`), tipos de CI e de ferramenta de gestão de projeto ampliados para geradores e docs.
- Rules **`agent-output-hygiene.mdc`** (chat ≠ artefato versionado) e **`docs-professional-standard.mdc`** (documentação herdável, sem contexto transitório).
- Comando **`/git-staging`** (alias de `git homolog`) em `.cursor/commands/git-staging.md`.
- Decisões em `.cursor/memory/decisions/`: framework HITL (contra autonomia sem revisão), harness estrutural vs stack, output hygiene, docs professional standard.
- `add-skills.md`, `install.md`, `categories.md`, `registry-schema.md`, `skills-registry.json`, scripts `build-registry.sh` e `new-skill.sh`, `HANDOFF.md.example`.

### Alterado

- **Public Harness F0:** tese de framework (autonomia + humano no loop); spine DevOps (`git staging` ≡ `git homolog` → `git prod` → memory-loop); PM (ClickUp) e n8n **on demand**, não core.
- `autogit/gitupdate.md`, `autogit/plan-routine.md`: rotinas alinhadas ao spine DevOps e sinônimos staging/homolog.
- Agents, rules, skills (`.cursor/` + `registry/skills/core/`) e commands revisados para hygiene, docs standard e HITL.
- `cursor-handoff`, README e `docs/cursor-3-features.md` alinhados à narrativa de harness estrutural.

### Alterado

- `docs/repository-boundaries.md`: fluxo homolog → prod → **`pnpm git:trigger-public-sync`** (além de tag/dispatch manual). `autogit/gitupdate.md`: passo 13 detalhado; resumo em `git prod` (What it does).
- `.gitignore`: ignorar `.cursor/plans/**/*.plan.md` (inclui `archive/`); snapshots de plano arquivado deixam de ser candidatos a commit.
- `autogit/gitupdate.md`: seção sobre nomenclatura `main` / `homologacao`, ambientes de CI vs branches e boas práticas GitHub/GitLab.
- `.cursor/memory/`: índice único (errors + decisions) e decisão registrada sobre branches e ambientes.
- **Narrativa de handoff unificada:** handoff em arquivo é a fonte da verdade; features nativas do Cursor (summaries, `/resume`, Agents Window) complementam - não substituem.
- `context-guardian.mdc`: planejar por ~50% da janela, gravar HANDOFF após cada task, aviso proativo em ~60%.
- `cursor-plan-handoff.mdc`: um HANDOFF por projeto, atualizar to-dos sempre, sugerir rotinas pós-task; CLI + script `./cursor-handoff` opcional documentados.
- `.cursor/commands/handoff.md`, `context-librarian.md`: fluxo completo e rotinas pós-task.
- `docs/cursor-3-features.md`: Cursor nativo como complemento, não substituto.
- `generator/cursor.ts`: rules geradas incluem handoff awareness (regra `03-handoff.mdc`).
- README, `docs/github-about.md`, `docs/creating-skills.md`: lista completa de comandos CLI; esclarecimento core skills vs `registry/`; `add` descrito como core + community.
- `agent-kit add`: descrição do comando (core ou community).
- `agent-kit handoff`: plano ativo → HANDOFF.md; `./cursor-handoff handoff` opcional quando o script existe na raiz (Unix; Windows orientar Git Bash/WSL).
- `docs/CONTRIBUTING.md`: seção **GitHub CLI (`gh`)** - PAT fine-grained vs `checks:read`, OAuth no navegador ou PAT classic com `repo`.
- `CHANGELOG.md` reformatado para [Keep a Changelog](https://keepachangelog.com/) com seções PT-BR, `[Unreleased]` e links de comparação.
- `registry/registry.json`: estrutura separada em `{ core, community }` em vez de array flat.
- `registry/client.ts`: nova função `allSkills()` que busca em core + community.
- `registry/install.ts`: detecta core vs community + `installSkillsByIds` para instalação em lote.
- `registry/types.ts`: `RegistryIndex.skills` agora é `{ core, community }`.

### Removido

- Dependência `zod` do CLI (não era utilizada em nenhum arquivo).

### Corrigido

- CI (GitHub Actions): `pnpm/action-setup@v4` não recebe mais `version` duplicada; usa `packageManager` do `package.json` (`pnpm@10.0.0`).

---

## [3.0.0] - 2026-04-05

### Adicionado

- Monorepo com `pnpm` + `turbo` e CLI em TypeScript (`packages/cli`).
- Scanner de projeto (`agent-kit scan`): detecta stack, IDE, estrutura existente.
- Wizard dual-path: setup guiado para repos existentes e greenfield.
- Gerador adaptativo: gera regras, skills e templates conforme IDE e plano/tier.
- Registry installer (`agent-kit add <skill>`): instala skills do catálogo core/community.
- Estrutura `registry/` (core + community) e `templates/` por IDE.
- `autogit/gitupdate.md`: rotinas `git homolog` / `git prod` com Conventional Commits, SemVer e CHANGELOG.
- `autogit/plan-routine.md`: roteiro de criação de planos com ClickUp sync.
- `git-hooks/prepare-commit-msg`: remove `Co-authored-by: Cursor` dos commits.
- `.cursor/commands/`: git-homolog, git-prod, handoff, continuar-plano, iniciar-projeto, context-status, dicas, resumo.
- `.cursor/agents/`: 12 subagentes (git-autogit, cleancode-refactor, context-librarian, docs-repo, json-guardian, n8n-workflows, prompts-agents, security-reviewer, sql-schema, tech-lead, testes-roteiros, clickup-tasks).
- `.cursor/rules/`: regras always-on (general, git-workflow, clickup, plan-handoff, context-guardian, ux-tone).
- CI via GitHub Actions (lint, test, build).
- Documentação: getting-started, creating-skills, cursor-3-features, CONTRIBUTING.

### Alterado

- Migração completa de v2 (shell script + JSON registry) para v3 (TypeScript monorepo).
- v2 preservada em `_legacy/v2/` para referência.

---

[Unreleased]: https://github.com/agent-kit-startup/agent-kit/compare/v4.0.0...HEAD
[4.0.0]: https://github.com/agent-kit-startup/agent-kit/compare/v3.5.1...v4.0.0
[3.5.1]: https://github.com/agent-kit-startup/agent-kit/compare/v3.5.0...v3.5.1
[3.5.0]: https://github.com/agent-kit-startup/agent-kit/compare/v3.4.0...v3.5.0
[3.4.0]: https://github.com/agent-kit-startup/agent-kit/compare/v3.3.1...v3.4.0
[3.3.1]: https://github.com/agent-kit-startup/agent-kit/compare/v3.3.0...v3.3.1
[3.3.0]: https://github.com/agent-kit-startup/agent-kit/compare/v3.2.0...v3.3.0
[3.2.0]: https://github.com/agent-kit-startup/agent-kit/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/agent-kit-startup/agent-kit/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/agent-kit-startup/agent-kit/releases/tag/v3.0.0
