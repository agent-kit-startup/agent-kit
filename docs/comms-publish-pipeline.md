# Comms draft → HITL → publish pipeline

Kit-native first: community skill `mission-kit-comms`, agent `.cursor/agents/mission-kit-comms.md`, Ask questions (numbered-list fallback), optional local draft script. **n8n is not wired** and is not a Core Pack or factory dependency.

Nothing in this pipeline performs an HTTP post to X, Discord, Slack, Medium, Substack, or HN. Release posts are published by the operator from compose links (below); only the Discord Release webhook posts on its own.

## Flow

```text
CHANGELOG / Release / calendar row
  → draft (agent or comms-draft.mjs)
  → operator Ask: Post / Edit / Discard
  → only the human publishes on the network
```

Fail closed: if Ask is skipped, do not publish. The script's `--publish` flag exits non-zero on purpose.

## Release posts (decided 2026-11-24: Ask, then compose links the operator clicks)

```text
/kit-prod Done for version X (or the Colony release routine)
  → agent writes the release thread from the closed CHANGELOG section (release template)
  → operator Ask release-post: Post / Edit / Skip
  → Post: one compose link per post (X intent, Bluesky intent, Mastodon compose link)
  → operator clicks and publishes; pastes each X post URL back so post N+1 replies to post N
  → one ledger line per network (version, network, posted URL)
```

- Only a release already live on npm and missionkit.io, and only the [release template](comms-templates/release.md). Authored posts keep the Ask flow above.
- The agent never types, clicks or schedules inside x.com or any other network and never drives a browser there (X automation rules). No posting token, no posting client, no third-party scheduler (Typefully, Buffer), no n8n. Hacker News is excluded.
- X: Web Intent `https://x.com/intent/post?text=<urlencoded>`, from post 2 on with `&in_reply_to=<id of the previous post>`, emitted one at a time. Bluesky: `https://bsky.app/intent/compose?text=<urlencoded>`. Mastodon: a compose link on the own instance (GoToSocial has no integrated web client, so a client compose link or copy-paste, chosen in to-do `c9-native-mirror`). A network with no verified reply parameter gets one condensed post. Link shapes are verified against the official docs in c9 before the script emits them.
- A network row is active only once its account exists (Bluesky after to-do `c7-tier1-accounts`, Mastodon after `c8b-mastodon-instance`).
- A step after Done never gates Done, never reopens it and never authorizes another tag. `Skip`, an unfinished thread or a missing network is one follow-up line in the release's HANDOFF record (network, evidence, next step) and is fixed outside the release. The fail-closed Done and post-prod rows of `/kit-prod` are unchanged.
- Discord receives the release from the GitHub Release webhooks into `#releases` ([automation](community/discord-server.md#automation-zero-hosting)): the only release path that posts without an Ask (server-side, Release events only, no authored text).

**Transition:** `.cursor/scripts/release-mirror.mjs` and `/kit-prod` section 6 still describe the earlier gated-client flow (every network gated, nothing posts). To-do `c9-native-mirror` reworks them into the link builder and the Ask-then-links loop. Tests today: `node --test .cursor/scripts/release-mirror.test.mjs` (no network).

Record: ADR `2026-11-21_community-presence-discord-and-release-mirror` (Accepted 2026-11-22, amended for the rename; amendment 2026-12-05 for compose links Accepted). Channel dispositions: [comms-channel-map.md](comms-channel-map.md).

## Draft script

```bash
node .cursor/scripts/comms-draft.mjs --kind recap --channel x
node .cursor/scripts/comms-draft.mjs --kind release --channel medium --version 5.0.0
node .cursor/scripts/comms-draft.mjs --kind contributor-ask --channel github
```

Writes under `.cursor/comms-drafts/` (gitignored). Idempotent: same kind+channel+UTC day reuses the file unless `--force-new`. `--publish` always refuses.

Tests: `node --test .cursor/scripts/comms-draft.test.mjs`.

## Discord provisioning script

```bash
node .cursor/scripts/discord-provision.mjs                      # plan against an empty server, no network
node .cursor/scripts/discord-provision.mjs --guild <id>         # read the live server (GET only) and plan
node .cursor/scripts/discord-provision.mjs --guild <id> --apply --ask-provenance "<recorded operator decision>"
```

Reads the machine-readable block of [community/discord-server.md](community/discord-server.md) and converges the server to it: roles, categories, channels, permission overwrites, server settings, AutoMod rules and pinned messages. Dry-run by default; `--apply` refuses without the token, the server id and the recorded apply decision. Re-running after an apply plans zero changes. Pins with an unresolved placeholder (`--var discussionsUrl=...`) are skipped. Community, onboarding and the banner print as operator steps. The token is never printed. Tests: `node --test .cursor/scripts/discord-provision.test.mjs` (no network).

## Profile kits

```bash
node .cursor/scripts/presence-kits.mjs                 # every network and name
node .cursor/scripts/presence-kits.mjs --network mastodon
node .cursor/scripts/presence-kits.mjs --check         # validate only
```

Generates one paste-ready profile kit per network and name (handle candidates in order, display name, bio, links, avatar and banner sources) from [community/presence-source.json](community/presence-source.json), under `.cursor/comms-drafts/presence/` (gitignored). The operator pastes them while creating each account and records the live URL in [comms-presence.md](comms-presence.md). Field limits are applied only where an official page states them; elsewhere the kit shows both bios and says the limit is not verified. It never truncates a bio and never calls a network. The names are Mission Kit, Outpost and Oligarchy (Colony renamed Outpost, 2026-11-21); the Outpost links and avatar still point at `colony.missionkit.io` and `agent-kit-startup/colony`, which resolve today, until plan `missionkit-rename-2026-11-22` moves them. Tests: `node --test .cursor/scripts/presence-kits.test.mjs`.

## Env contract (names only)

Do **not** create a committed `.env` file (`.env` and `.env.*` are gitignored). Document names here. Live values stay in the operator's local `.env` (untracked).

| Name | Used for | Required to draft? | Required to post? |
|------|----------|--------------------|-------------------|
| `MISSION_KIT_COMMS_X_BEARER` | X API: operator tools only. Retired for release posts (compose links, 2026-11-24) | no | yes, if the human uses an API client |
| `MISSION_KIT_COMMS_BLUESKY_APP_PASSWORD` | Retired for release posts (compose links, 2026-11-24); name kept until to-do `c9-native-mirror` removes it from `release-mirror.mjs` | no | no |
| `MISSION_KIT_COMMS_MASTODON_TOKEN` | Retired for release posts (compose links, 2026-11-24); name kept until to-do `c9-native-mirror` removes it from `release-mirror.mjs` | no | no |
| `MISSION_KIT_COMMS_THREADS_TOKEN` | Retired for release posts (2026-11-24); a future client needs its own decision | no | no |
| `MISSION_KIT_COMMS_LINKEDIN_TOKEN` | Retired for release posts (2026-11-24); a future client needs its own decision | no | no |
| `MISSION_KIT_COMMS_TELEGRAM_BOT_TOKEN` | Retired for release posts (2026-11-24); Tier 3 hold | no | no |
| `MISSION_KIT_COMMS_MATRIX_TOKEN` | Retired for release posts (2026-11-24); Tier 3 hold | no | no |
| `MISSION_KIT_COMMS_DISCORD_WEBHOOK` | Discord webhook | no | yes, if used |
| `MISSION_KIT_DISCORD_BOT_TOKEN` | Discord bot token for [server provisioning](community/discord-server.md) (`discord-provision.mjs`); posts only the spec's pinned messages, after the apply Ask | no | yes, to apply |
| `MISSION_KIT_DISCORD_GUILD_ID` | Discord server id (not a secret; kept beside the token) | no | yes, to apply |
| `MISSION_KIT_COMMS_SLACK_WEBHOOK` | Slack webhook | no | yes, if used |
| `MISSION_KIT_COMMS_MEDIUM_TOKEN` | Medium | no | yes, if used |
| `MISSION_KIT_COMMS_SUBSTACK_SESSION` | Substack | no | yes, if used |
| `MISSION_KIT_GROK_API_KEY` | xAI API for the [Grok community manager bot](grok-community-manager.md) (triage/drafting only) | yes, for that bot | no |

The draft script must not print env values. Webhooks that post without a recorded HITL decision are forbidden. For the Discord Release webhook only, the recorded decision is the `/kit-prod` production confirmation of that version; no other webhook, bot or client posts without a per-post Ask, and release posts on other networks go through the Ask `release-post`.

## Rate limits and idempotency

- One public post per calendar row per channel unless the operator explicitly asks to retry.
- Draft ids: `{kind}-{channel}-{YYYY-MM-DD}`.
- Recaps must not duplicate the previous day's file without `--force-new`.

## GitHub Action

No workflow in this repo posts comms. A `workflow_dispatch` that published would still need a human click; even that is deferred so secrets never sit on CI for social posts.
