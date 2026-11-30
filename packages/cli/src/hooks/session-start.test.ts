import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { formatSessionStartOutput } from "./format-session-start.js";
import { HANDOFF_EXCERPT_MAX_BYTES } from "./handoff-excerpt.js";
import {
  COLONY_HOST_HINT,
  CURSOR_AWARENESS_NUDGE,
  HARD_RULES,
  PI_HOST_HITL,
} from "./hard-rules.js";
import { buildPreCompactUserMessage } from "./pre-compact.js";
import {
  type AuditSessionCommandRunner,
  buildSessionStartAdditionalContext,
  type CursorAwarenessSpawn,
  colonyHostSection,
  cursorAwarenessSection,
  detachedAuditSessionsSection,
  formatSessionAge,
  parseScreenDetachedAuditSessions,
  parseTmuxDetachedAuditSessions,
  parseUnprocessedDogfoodItems,
  runSectionWithDeadline,
  type SectionAttempt,
  type SectionChildTracker,
  type SessionStartSpawnDeps,
  sectionAttemptNeedsStamp,
  shouldEmitCursorAwarenessNudge,
  updateCheckSection,
  withDeadline,
} from "./session-start.js";

describe("parseUnprocessedDogfoodItems", () => {
  it("skips None placeholders", () => {
    const text = "### Unprocessed Files\n\n*None*\n\n### Processed Files\n";
    expect(parseUnprocessedDogfoodItems(text)).toEqual([]);
  });

  it("collects file bullets", () => {
    const text = "### Unprocessed Files\n\n- `a.md`\n- `b.md`\n\n### Processed Files\n";
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`a.md`", "`b.md`"]);
  });

  it("accepts consumer ## Unprocessed Files and stops at ## Processed", () => {
    const text =
      "# Dogfood Inbox\n\n## Unprocessed Files\n- `note.md` — pending\n\n## Processed Files\n- `done.md`\n";
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`note.md` — pending"]);
  });

  it("stops ### Unprocessed at a higher ## Processed heading", () => {
    const text = "### Unprocessed Files\n- `a.md`\n\n## Processed Files\n- `b.md`\n";
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`a.md`"]);
  });

  it("stops ## Unprocessed at a deeper ### Processed heading (no leak)", () => {
    const text = "## Unprocessed Files\n- `a.md`\n\n### Processed Files\n- `done.md`\n";
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`a.md`"]);
  });

  it("collects markdown table rows (first cell)", () => {
    const text = [
      "## Unprocessed Files",
      "",
      "| Note | Status |",
      "|------|--------|",
      "| `issue-37.md` | pending |",
      "| `other.md` | pending |",
      "",
      "## Processed Files",
      "| `done.md` | done |",
      "",
    ].join("\n");
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`issue-37.md`", "`other.md`"]);
  });

  it("collects numbered list items", () => {
    const text =
      "### Unprocessed Files\n1. `first.md`\n2) `second.md`\n\n### Processed Files\n3. `done.md`\n";
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`first.md`", "`second.md`"]);
  });

  it("skips the table header row before a separator (not a word allowlist)", () => {
    const text = [
      "## Unprocessed Files",
      "",
      "| Nota | Status |",
      "| --- | --- |",
      "| `issue-37.md` | pending |",
      "",
      "## Processed Files",
      "| `done.md` | done |",
      "",
    ].join("\n");
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`issue-37.md`"]);
  });

  it("stops Unprocessed at ### Processed without the word Files (no leak)", () => {
    const text = [
      "## Unprocessed Files",
      "- `a.md`",
      "",
      "### Processed",
      "- `done.md`",
      "| `later.md` | done |",
      "",
    ].join("\n");
    expect(parseUnprocessedDogfoodItems(text)).toEqual(["`a.md`"]);
  });
});

describe("buildPreCompactUserMessage", () => {
  it("includes usage percent when provided", () => {
    const out = buildPreCompactUserMessage({ context_usage_percent: 85, trigger: "auto" });
    expect(out.user_message).toContain("~85%");
    expect(out.user_message).toContain("/continue-plan");
  });
});

describe("buildSessionStartAdditionalContext", () => {
  async function fixtureRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "ak-session-"));
    await mkdir(path.join(root, ".cursor", "context"), { recursive: true });
    await writeFile(path.join(root, ".cursor", "agent-kit.json"), '{"schemaVersion":1}\n', "utf8");
    return root;
  }

  it("pi host adds only the numbered-list HITL section after the hard rules; cursor and claude are unchanged", async () => {
    const root = await fixtureRoot();
    await writeFile(
      path.join(root, ".cursor", "HANDOFF.md"),
      "# Handoff\n\n- **Plan:** `p.plan.md`\n",
      "utf8",
    );
    const seams = {
      liveRoster: async () => {
        throw new Error("no roster in this test");
      },
      updateNotice: { env: { AGENT_KIT_NO_UPDATE_CHECK: "1" } },
    };
    const build = async (host?: "cursor" | "claude" | "pi") =>
      (await buildSessionStartAdditionalContext(root, {}, { ...seams, host })).additional_context;
    const base = await build();
    expect(base.startsWith(HARD_RULES)).toBe(true);
    expect(await build("cursor")).toBe(base);
    expect(await build("claude")).toBe(base);
    expect(base).not.toContain(PI_HOST_HITL);
    const pi = await build("pi");
    expect(pi).toBe(`${HARD_RULES}\n\n${PI_HOST_HITL}${base.slice(HARD_RULES.length)}`);
  });

  it("the pi HITL section names the numbered-list fallback, stop on skip, and the /git-prod rule", () => {
    expect(PI_HOST_HITL).toContain(
      "print one line `HITL_GATE: <ask-id> | <label 1> | <label 2> | ...` immediately followed by the same labels as one numbered list",
    );
    expect(PI_HOST_HITL).toContain("WAIT for the operator's answer");
    expect(PI_HOST_HITL).toContain("Skip or cancel means stop.");
    expect(PI_HOST_HITL).toContain("Never `/git-prod` without the operator's explicit yes.");
    expect(PI_HOST_HITL).toContain("no structured question tool");
    expect(PI_HOST_HITL).not.toContain("AskUserQuestion");
  });

  it("assembles a HANDOFF excerpt when the file exists", async () => {
    const root = await fixtureRoot();
    await writeFile(
      path.join(root, ".cursor", "HANDOFF.md"),
      [
        "# Handoff - sample",
        "",
        "- **Plan:** `sample.plan.md`",
        "- **Gaps:** none",
        "- **Instruction for the next agent:** Resume Phase 1.",
        "",
      ].join("\n"),
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("## Current HANDOFF.md (excerpt)");
    expect(additional_context).toContain("`sample.plan.md`");
    expect(additional_context).toContain("Resume Phase 1.");
    expect(additional_context).not.toContain("No handoff file yet");
    // Hard rules preamble is always first.
    expect(additional_context.indexOf("## Current HANDOFF.md")).toBeGreaterThan(0);
    expect(additional_context).toContain("## Pending plans (index)");
    expect(additional_context).toContain("- active: `sample.plan.md`");
  });

  it("caps a large HANDOFF excerpt by bytes, keeps machine fields, in both formats", async () => {
    const root = await fixtureRoot();
    const prose = Array.from(
      { length: 40 },
      (_, i) => `- **Tick ${i} (phase${i}, completed):** ${"detail — ".repeat(400)}`,
    );
    const handoff = [
      "# Handoff - big",
      "",
      "- **Plan:** `big.plan.md`",
      "- **Mode:** run-plan-all",
      ...prose,
      "- **Instruction for the next agent:** Resume Phase 1.",
      "",
      "## Work Status",
      "",
      "- **In progress:** phase4",
      "- **Backlog plans:** none",
      "  - `queued.plan.md` (enqueued 2026-09-19)",
      "- **Parked plans:** none",
      "- **Run queue:** `big.plan.md`",
      "- **Queue cursor:** 1/1",
      "- **Queue status:** running",
      "",
    ].join("\n");
    expect(Buffer.byteLength(handoff, "utf8")).toBeGreaterThan(3 * HANDOFF_EXCERPT_MAX_BYTES);
    await writeFile(path.join(root, ".cursor", "HANDOFF.md"), handoff, "utf8");
    const { additional_context } = await buildSessionStartAdditionalContext(root);

    const start = additional_context.indexOf("## Current HANDOFF.md (excerpt)");
    const end = additional_context.indexOf("## Pending plans (index)");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const section = additional_context.slice(start, end);
    // Section = heading + excerpt (<= cap) + one note line.
    expect(Buffer.byteLength(section, "utf8")).toBeLessThan(HANDOFF_EXCERPT_MAX_BYTES + 256);
    expect(section).toContain("_Excerpt capped at 12 KB (");
    expect(section).toMatch(/ …\[truncated \d+ chars\]/);
    for (const machine of [
      "- **Plan:** `big.plan.md`",
      "- **Mode:** run-plan-all",
      "- **In progress:** phase4",
      "- **Backlog plans:** none",
      "  - `queued.plan.md` (enqueued 2026-09-19)",
      "- **Parked plans:** none",
      "- **Run queue:** `big.plan.md`",
      "- **Queue cursor:** 1/1",
      "- **Queue status:** running",
      "- **Instruction for the next agent:** Resume Phase 1.",
    ]) {
      expect(section.split("\n")).toContain(machine);
    }
    // 54 source lines: everything up to the blank after Queue status is inside the 60-line bound.
    expect(section).toContain("- **Tick 0 (phase0, completed):**");
    expect(section).toContain("- **Tick 39 (phase39, completed):**");

    // Both hook formats wrap the same capped context.
    const claude = formatSessionStartOutput(additional_context, "claude");
    expect(claude).toBe(additional_context);
    const cursor = JSON.parse(formatSessionStartOutput(additional_context, "cursor")) as {
      additional_context: string;
    };
    expect(cursor.additional_context).toBe(additional_context);
    expect(Buffer.byteLength(claude, "utf8")).toBeLessThan(2 * HANDOFF_EXCERPT_MAX_BYTES);
  });

  it("leaves a small HANDOFF excerpt uncapped (no note, no marker)", async () => {
    const root = await fixtureRoot();
    await writeFile(
      path.join(root, ".cursor", "HANDOFF.md"),
      "# Handoff\n\n- **Plan:** `s.plan.md`\n- **Gaps:** none\n",
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("- **Gaps:** none");
    expect(additional_context).not.toContain("Excerpt capped");
    expect(additional_context).not.toContain("[truncated");
  });

  it("notes missing HANDOFF when absent", async () => {
    const root = await fixtureRoot();
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("## HANDOFF.md");
    expect(additional_context).toContain("No handoff file yet");
  });

  it("surfaces unresolved essential readiness before optional items", async () => {
    const root = await fixtureRoot();
    await writeFile(
      path.join(root, ".cursor", "context", "readiness.json"),
      JSON.stringify({
        pillars: [
          {
            id: "git",
            checks: [
              {
                id: "git.remote",
                essential: true,
                status: "pending",
                title: "Configure git remote",
                actions: [
                  {
                    id: "set-remote",
                    recommendation: "Add origin remote URL",
                  },
                ],
              },
              {
                id: "optional.skin",
                essential: false,
                status: "pending",
                title: "Pick a skin",
              },
            ],
          },
        ],
      }),
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("## Repository readiness");
    expect(additional_context).toContain("Unresolved essential check: `set-remote`");
    expect(additional_context).toContain("Add origin remote URL");
    expect(additional_context).toContain("`/agent-kit-onboard`");
    expect(additional_context).not.toContain("Optional readiness item: `optional.skin`");
  });

  it("surfaces optional readiness when no essential remains", async () => {
    const root = await fixtureRoot();
    await writeFile(
      path.join(root, ".cursor", "context", "readiness.json"),
      JSON.stringify({
        pillars: [
          {
            id: "ux",
            checks: [
              {
                id: "persona",
                essential: false,
                status: "pending",
                title: "Confirm persona",
                actions: [{ id: "pick-persona", recommendation: "Choose a default persona" }],
              },
            ],
          },
        ],
      }),
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("Optional readiness item: `pick-persona`");
    expect(additional_context).toContain("does not block");
  });

  it("surfaces dogfood inbox hint for factory dogfood/README.md", async () => {
    const root = await fixtureRoot();
    await mkdir(path.join(root, "dogfood"), { recursive: true });
    await writeFile(
      path.join(root, "dogfood", "README.md"),
      "### Unprocessed Files\n\n- `cursor_example_2026_07_31.md` - example\n\n### Processed Files\n",
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("## Dogfood inbox");
    expect(additional_context).toContain("/dogfood");
  });

  it("surfaces dogfood inbox hint for consumer .cursor/dogfood/README.md", async () => {
    const root = await fixtureRoot();
    await mkdir(path.join(root, ".cursor", "dogfood"), { recursive: true });
    await writeFile(
      path.join(root, ".cursor", "dogfood", "README.md"),
      "### Unprocessed Files\n\n- `cursor_example_2026_07_31.md` - example\n\n### Processed Files\n",
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).toContain("## Dogfood inbox");
    expect(additional_context).toContain("/dogfood");
  });

  it("does not surface dogfood inbox hint when no unprocessed items exist", async () => {
    const root = await fixtureRoot();
    await mkdir(path.join(root, "dogfood"), { recursive: true });
    await writeFile(
      path.join(root, "dogfood", "README.md"),
      "### Unprocessed Files\n\n*None*\n\n### Processed Files\n",
      "utf8",
    );
    const { additional_context } = await buildSessionStartAdditionalContext(root);
    expect(additional_context).not.toContain("## Dogfood inbox");
  });

  it("adds the Colony host line only when COLONY_HOST_CLI is set", async () => {
    const root = await fixtureRoot();
    vi.stubEnv("COLONY_HOST_CLI", "");
    try {
      const off = await buildSessionStartAdditionalContext(root);
      expect(off.additional_context).not.toContain("Colony host");
      vi.stubEnv("COLONY_HOST_CLI", "/opt/colony/colony");
      const on = await buildSessionStartAdditionalContext(root);
      expect(on.additional_context).toContain(COLONY_HOST_HINT);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("colonyHostSection", () => {
  it("names the request kinds and waits for the operator", () => {
    expect(colonyHostSection({})).toBeNull();
    expect(colonyHostSection({ COLONY_HOST_CLI: "  " })).toBeNull();
    const line = colonyHostSection({ COLONY_HOST_CLI: "/usr/bin/colony" }) ?? "";
    expect(line.split("\n")).toHaveLength(1);
    for (const kind of ["merge-pr <N>", "rerun-checks", "push-branch"])
      expect(line).toContain(kind);
    expect(line).toContain('"$COLONY_HOST_CLI" request');
    expect(line).toContain("2 denied: final");
  });
});

describe("detached audit-session visibility (phase3)", () => {
  const NOW_EPOCH = 1_760_000_000;
  const NOW_MS = NOW_EPOCH * 1000;

  it("tmux parser: detached namespace-wide only (scoped, legacy, foreign tokens)", () => {
    const out = [
      // Detached workspace-scoped: counted.
      `agent-kit-audit-deadbeef-101 0 ${NOW_EPOCH - 300}`,
      // Detached legacy unscoped: counted.
      `agent-kit-audit-1234 0 ${NOW_EPOCH - 7200}`,
      // Detached foreign token: counted (host-wide namespace).
      `agent-kit-audit-cafebabe-77 0 ${NOW_EPOCH - 60}`,
      // Attached audit session: operator work in progress, never counted.
      `agent-kit-audit-deadbeef-202 1 ${NOW_EPOCH - 9999}`,
      // Non-audit session: excluded.
      `main 0 ${NOW_EPOCH - 50}`,
      "",
    ].join("\n");
    const sessions = parseTmuxDetachedAuditSessions(out, NOW_EPOCH);
    expect(sessions.map((s) => s.name)).toEqual([
      "agent-kit-audit-deadbeef-101",
      "agent-kit-audit-1234",
      "agent-kit-audit-cafebabe-77",
    ]);
    expect(sessions.map((s) => s.ageSeconds)).toEqual([300, 7200, 60]);
  });

  it("screen parser: Detached counted, Attached excluded, socket path resolved", () => {
    const listing = [
      "There are screens on:",
      "\t4242.agent-kit-audit-deadbeef-99\t(Detached)",
      "\t4243.agent-kit-audit-77\t(Attached)",
      "\t4244.other-session\t(Detached)",
      "3 Sockets in /tmp/screens/S-user.",
      "",
    ].join("\n");
    const entries = parseScreenDetachedAuditSessions(listing);
    // "(Detached)" must not match the [Aa]ttached exclusion (single t before "ached").
    expect(entries).toEqual([
      {
        name: "agent-kit-audit-deadbeef-99",
        socketPath: "/tmp/screens/S-user/4242.agent-kit-audit-deadbeef-99",
      },
    ]);
  });

  it("formatSessionAge humanizes seconds", () => {
    expect(formatSessionAge(42)).toBe("42s");
    expect(formatSessionAge(90)).toBe("1m");
    expect(formatSessionAge(7200)).toBe("2h");
    expect(formatSessionAge(180_000)).toBe("2d");
  });

  it("emits count and oldest age when detached sessions exist", async () => {
    const runCommand: AuditSessionCommandRunner = async (cmd) =>
      cmd === "tmux"
        ? [
            `agent-kit-audit-deadbeef-101 0 ${NOW_EPOCH - 300}`,
            `agent-kit-audit-1234 0 ${NOW_EPOCH - 7200}`,
          ].join("\n")
        : null;
    const section = await detachedAuditSessionsSection({ runCommand, now: () => NOW_MS });
    expect(section).toContain("## Detached audit sessions (host)");
    expect(section).toContain("2 detached `agent-kit-audit-*` PTY sessions");
    expect(section).toContain("oldest ~2h");
  });

  it("reports oldest age unknown when no age is determinable", async () => {
    const listing = [
      "There is a screen on:",
      "\t4242.agent-kit-audit-deadbeef-99\t(Detached)",
      "1 Socket in /nonexistent-sockdir-for-test.",
      "",
    ].join("\n");
    const runCommand: AuditSessionCommandRunner = async (cmd) =>
      cmd === "screen" ? listing : null;
    const section = await detachedAuditSessionsSection({ runCommand, now: () => NOW_MS });
    expect(section).toContain("1 detached `agent-kit-audit-*` PTY session on");
    expect(section).toContain("(oldest age unknown)");
  });

  it("is silent when no audit sessions exist", async () => {
    const runCommand: AuditSessionCommandRunner = async (cmd) =>
      cmd === "tmux" ? `main 0 ${NOW_EPOCH - 50}\n` : "No Sockets found in /tmp/screens/S-user.\n";
    expect(await detachedAuditSessionsSection({ runCommand, now: () => NOW_MS })).toBeNull();
  });

  it("is silent when both tools are missing (runner yields null)", async () => {
    const runCommand: AuditSessionCommandRunner = async () => null;
    expect(await detachedAuditSessionsSection({ runCommand, now: () => NOW_MS })).toBeNull();
  });

  it("fails open (null) when the runner throws", async () => {
    const runCommand: AuditSessionCommandRunner = async () => {
      throw new Error("boom");
    };
    expect(await detachedAuditSessionsSection({ runCommand, now: () => NOW_MS })).toBeNull();
  });
});

describe("cursor awareness sessionStart gate (T4)", () => {
  it("shouldEmitCursorAwarenessNudge requires changelog-ahead", () => {
    expect(
      shouldEmitCursorAwarenessNudge({
        status: "gaps-found",
        gaps: [{ id: "open-action-A4" }],
      }),
    ).toBe(false);
    expect(
      shouldEmitCursorAwarenessNudge({
        status: "gaps-found",
        gaps: [{ id: "changelog-ahead" }],
      }),
    ).toBe(true);
    expect(shouldEmitCursorAwarenessNudge({ status: "current", gaps: [] })).toBe(false);
  });

  it("omits nudge when gaps lack changelog-ahead", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-cursor-nudge-"));
    await mkdir(path.join(root, ".cursor", "context"), { recursive: true });
    await writeFile(
      path.join(root, ".cursor", "context", "config.json"),
      JSON.stringify({ cursorUpdateCheck: { enabled: true } }),
      "utf8",
    );

    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
    };
    child.stdout = new EventEmitter();
    const spawnFn = vi.fn(() => {
      queueMicrotask(() => {
        child.stdout.emit(
          "data",
          Buffer.from(
            JSON.stringify({
              status: "gaps-found",
              gaps: [{ id: "open-action-A4" }],
            }),
          ),
        );
        child.emit("close", 0);
      });
      return child as unknown as ReturnType<typeof import("node:child_process").spawn>;
    }) as unknown as CursorAwarenessSpawn;

    const section = await cursorAwarenessSection(root, { spawnFn });
    expect(section).toBeNull();
  });

  it("emits nudge only when changelog-ahead is present", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-cursor-nudge-"));
    await mkdir(path.join(root, ".cursor", "context"), { recursive: true });
    await writeFile(
      path.join(root, ".cursor", "context", "config.json"),
      JSON.stringify({ cursorUpdateCheck: { enabled: true } }),
      "utf8",
    );

    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
    };
    child.stdout = new EventEmitter();
    const spawnFn = vi.fn(() => {
      queueMicrotask(() => {
        child.stdout.emit(
          "data",
          Buffer.from(
            JSON.stringify({
              status: "gaps-found",
              gaps: [{ id: "changelog-ahead" }],
            }),
          ),
        );
        child.emit("close", 0);
      });
      return child as unknown as ReturnType<typeof import("node:child_process").spawn>;
    }) as unknown as CursorAwarenessSpawn;

    const section = await cursorAwarenessSection(root, { spawnFn });
    expect(section).toBe(CURSOR_AWARENESS_NUDGE);
  });

  it("ENOENT on primary starts exactly one fallback spawn", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-cursor-nudge-"));
    await mkdir(path.join(root, ".cursor", "context"), { recursive: true });
    await writeFile(
      path.join(root, ".cursor", "context", "config.json"),
      JSON.stringify({ cursorUpdateCheck: { enabled: true } }),
      "utf8",
    );

    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
    };
    child.stdout = new EventEmitter();
    const spawnMock = vi.fn(() => {
      queueMicrotask(() => {
        // Real ENOENT spawn emits error then close; both must hit the
        // settled/fallbackStarted guard so runFallback runs exactly once.
        child.emit("error", Object.assign(new Error("not found"), { code: "ENOENT" }));
        child.emit("close", 1);
      });
      return child as unknown as ReturnType<typeof import("node:child_process").spawn>;
    });
    const spawnFn = spawnMock as unknown as CursorAwarenessSpawn;
    const runFallback = vi.fn(async () => ({
      status: "gaps-found",
      gaps: [{ id: "changelog-ahead" }],
    }));

    const section = await cursorAwarenessSection(root, { spawnFn, runFallback });
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(runFallback).toHaveBeenCalledTimes(1);
    expect(section).toBe(CURSOR_AWARENESS_NUDGE);
  });
});

describe("sessionStart spawn sections: parallel + deadline", () => {
  async function enabledRoot(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "ak-session-deadline-"));
    await mkdir(path.join(root, ".cursor", "context"), { recursive: true });
    await writeFile(path.join(root, ".cursor", "agent-kit.json"), '{"schemaVersion":1}\n', "utf8");
    await writeFile(
      path.join(root, ".cursor", "context", "config.json"),
      JSON.stringify({
        updateCheck: { enabled: true },
        cursorUpdateCheck: { enabled: true },
        publicInboundCheck: { enabled: true },
      }),
      "utf8",
    );
    return root;
  }

  it("a hanging spawnFn is cut off by the deadline and the context still assembles", async () => {
    const root = await enabledRoot();
    await writeFile(
      path.join(root, ".cursor", "HANDOFF.md"),
      "# Handoff - hang\n\n- **Plan:** `hang.plan.md`\n",
      "utf8",
    );
    const killed: number[] = [];
    const spawnMock = vi.fn(() => {
      // Never emits data / error / close: a hung child.
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter;
        kill: () => boolean;
        unref: () => void;
      };
      child.stdout = new EventEmitter();
      child.kill = () => {
        killed.push(1);
        return true;
      };
      child.unref = () => {};
      return child as unknown as ReturnType<typeof import("node:child_process").spawn>;
    });
    const started = Date.now();
    const { additional_context } = await buildSessionStartAdditionalContext(
      root,
      {},
      { spawnFn: spawnMock as unknown as CursorAwarenessSpawn },
    );
    expect(Date.now() - started).toBeLessThan(8_000);
    // All three sections spawned (concurrently) and all three were killed.
    expect(spawnMock).toHaveBeenCalledTimes(3);
    expect(killed).toHaveLength(3);
    expect(additional_context.startsWith(HARD_RULES)).toBe(true);
    expect(additional_context).toContain("## Current HANDOFF.md (excerpt)");
    expect(additional_context).toContain("`hang.plan.md`");
  }, 15_000);

  it("releases a fallback child that a section starts after the deadline", async () => {
    const released: string[] = [];
    const fakeChild = (name: string) =>
      ({
        kill: () => {
          released.push(`${name}:kill`);
          return true;
        },
        unref: () => released.push(`${name}:unref`),
      }) as unknown as ChildProcess;
    let lateTrack: SectionChildTracker | undefined;
    const section = (_root: string, sectionDeps: SessionStartSpawnDeps) => {
      sectionDeps.track?.(fakeChild("primary"));
      lateTrack = sectionDeps.track;
      return new Promise<string | null>(() => {});
    };
    await expect(runSectionWithDeadline(section, "/tmp", undefined, 10)).resolves.toBeNull();
    expect(released).toEqual(["primary:kill", "primary:unref"]);
    // The primary's close would start a fallback now; it must not outlive the deadline.
    lateTrack?.(fakeChild("fallback"));
    expect(released).toEqual(["primary:kill", "primary:unref", "fallback:kill", "fallback:unref"]);
  });

  it("withDeadline passes a settled value through and nulls a late one", async () => {
    await expect(withDeadline(Promise.resolve("ok"), 1_000)).resolves.toBe("ok");
    const onDeadline = vi.fn();
    await expect(withDeadline(new Promise(() => {}), 10, onDeadline)).resolves.toBeNull();
    expect(onDeadline).toHaveBeenCalledTimes(1);
  });

  async function readConfig(root: string): Promise<Record<string, Record<string, unknown>>> {
    return JSON.parse(await readFile(path.join(root, ".cursor", "context", "config.json"), "utf8"));
  }

  /** Fresh child per call; emits the JSON `bodies[args[0]]` (or hangs when absent). */
  function jsonSpawn(bodies: Record<string, Record<string, unknown>>) {
    return vi.fn((_cmd: string, args: string[]) => {
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter;
        kill: () => boolean;
        unref: () => void;
      };
      child.stdout = new EventEmitter();
      child.kill = () => true;
      child.unref = () => {};
      const body = bodies[args[0] ?? ""];
      if (body) {
        queueMicrotask(() => {
          child.stdout.emit("data", Buffer.from(JSON.stringify(body)));
          child.emit("close", 0);
        });
      }
      return child as unknown as ReturnType<typeof import("node:child_process").spawn>;
    });
  }

  it("parent stamps all three sections once they run in parallel, children without --stamp", async () => {
    const root = await enabledRoot();
    const spawnMock = jsonSpawn({
      update: { status: "up-to-date" },
      "cursor-awareness": { status: "current", gaps: [], latestCursorVersion: "1.2.3" },
      "public-inbound-radar": { status: "ok" },
    });
    await buildSessionStartAdditionalContext(
      root,
      {},
      { spawnFn: spawnMock as unknown as CursorAwarenessSpawn },
    );
    expect(spawnMock).toHaveBeenCalledTimes(3);
    for (const call of spawnMock.mock.calls) expect(call[1]).not.toContain("--stamp");
    const cfg = await readConfig(root);
    expect(typeof cfg.updateCheck?.lastCheckedAt).toBe("string");
    expect(typeof cfg.cursorUpdateCheck?.lastCheckedAt).toBe("string");
    expect(cfg.cursorUpdateCheck?.lastSeenCursorVersion).toBe("1.2.3");
    expect(typeof cfg.publicInboundCheck?.lastCheckedAt).toBe("string");
    expect(cfg.updateCheck?.enabled).toBe(true);
  });

  it("a section cut by the deadline still gets its lastCheckedAt stamped", async () => {
    const root = await enabledRoot();
    // update + public-inbound answer; cursor-awareness hangs past the deadline.
    const spawnMock = jsonSpawn({
      update: { status: "up-to-date" },
      "public-inbound-radar": { status: "ok" },
    });
    await buildSessionStartAdditionalContext(
      root,
      {},
      { spawnFn: spawnMock as unknown as CursorAwarenessSpawn, deadlineMs: 50 },
    );
    const cfg = await readConfig(root);
    expect(typeof cfg.cursorUpdateCheck?.lastCheckedAt).toBe("string");
    expect(cfg.cursorUpdateCheck?.lastSeenCursorVersion ?? null).toBeNull();
    expect(typeof cfg.updateCheck?.lastCheckedAt).toBe("string");
    expect(typeof cfg.publicInboundCheck?.lastCheckedAt).toBe("string");
  });

  it("does not move lastCheckedAt when the child skipped on interval", async () => {
    const root = await enabledRoot();
    const stale = "2020-01-01T00:00:00.000Z";
    await writeFile(
      path.join(root, ".cursor", "context", "config.json"),
      JSON.stringify({
        updateCheck: { enabled: true, lastCheckedAt: stale },
        cursorUpdateCheck: { enabled: true, lastCheckedAt: stale },
        publicInboundCheck: { enabled: true, lastCheckedAt: stale },
      }),
      "utf8",
    );
    const spawnMock = jsonSpawn({
      update: { status: "skipped-interval" },
      "cursor-awareness": { status: "skipped-interval", gaps: [] },
      "public-inbound-radar": { status: "skipped-interval" },
    });
    await buildSessionStartAdditionalContext(
      root,
      {},
      { spawnFn: spawnMock as unknown as CursorAwarenessSpawn },
    );
    const cfg = await readConfig(root);
    expect(cfg.updateCheck?.lastCheckedAt).toBe(stale);
    expect(cfg.cursorUpdateCheck?.lastCheckedAt).toBe(stale);
    expect(cfg.publicInboundCheck?.lastCheckedAt).toBe(stale);
  });

  it("sectionAttemptNeedsStamp: spawned + not a prefs skip", () => {
    const a = (over: Partial<SectionAttempt>): SectionAttempt => ({
      spawned: true,
      timedOut: false,
      result: null,
      ...over,
    });
    expect(sectionAttemptNeedsStamp(a({ spawned: false, timedOut: true }))).toBe(false);
    expect(sectionAttemptNeedsStamp(a({ timedOut: true }))).toBe(true);
    expect(sectionAttemptNeedsStamp(a({ result: { status: "error" } }))).toBe(true);
    expect(sectionAttemptNeedsStamp(a({ result: { status: "skipped-offline" } }))).toBe(true);
    expect(sectionAttemptNeedsStamp(a({ result: { status: "skipped-disabled" } }))).toBe(false);
  });

  it("updateCheckSection: error then close on the primary starts exactly one fallback", async () => {
    const root = await enabledRoot();
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter };
    child.stdout = new EventEmitter();
    const spawnMock = vi.fn(() => {
      queueMicrotask(() => {
        child.emit("error", Object.assign(new Error("not found"), { code: "ENOENT" }));
        child.emit("close", 1);
      });
      return child as unknown as ReturnType<typeof import("node:child_process").spawn>;
    });
    const runFallback = vi.fn(async () => ({
      status: "update-available",
      installedVersion: "1.0.0",
      latestVersion: "1.1.0",
    }));

    const section = await updateCheckSection(root, {
      spawnFn: spawnMock as unknown as CursorAwarenessSpawn,
      runFallback,
    });
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(runFallback).toHaveBeenCalledTimes(1);
    expect(section).toContain("1.1.0");
  });
});

describe("buildSessionStartAdditionalContext: machine update notice", () => {
  it("adds the one notice line when an install is behind, and nothing when opted out", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ak-session-notice-"));
    await mkdir(path.join(root, ".cursor", "context"), { recursive: true });
    const home = path.join(root, "home");
    const installsFile = path.join(root, "cfg", "installs.json");
    await mkdir(path.dirname(installsFile), { recursive: true });
    await writeFile(
      installsFile,
      JSON.stringify({
        schemaVersion: 1,
        installs: [
          {
            path: path.join(home, "x"),
            remote: null,
            kitVersion: "3.0.0",
            cliVersion: "6.0.0",
            lastSeen: "2026-11-26T00:00:00.000Z",
            kind: "repo",
          },
        ],
      }),
      "utf8",
    );
    const fetchImpl = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    const notice = {
      env: {},
      homeDir: home,
      cliVersion: "6.22.0",
      fetchImpl,
      installsFile,
      file: path.join(root, "cfg", "update-notice.json"),
      cliPath: null,
    };
    const line =
      "Agent Kit: 1 install behind CLI 6.22.0, oldest v3.0.0 at ~/x (`agent-kit update --all`).";
    const on = await buildSessionStartAdditionalContext(root, {}, { updateNotice: notice });
    expect(on.additional_context).toContain(line);
    expect(on.additional_context.split(line)).toHaveLength(2);
    const off = await buildSessionStartAdditionalContext(
      root,
      {},
      { updateNotice: { ...notice, env: { AGENT_KIT_NO_UPDATE_CHECK: "1" } } },
    );
    expect(off.additional_context).not.toContain("Agent Kit: ");
  });
});
