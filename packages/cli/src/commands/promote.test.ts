import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  findPromoteMergeMethodRisk,
  formatRulesetPreflight,
} from "../plan-loop/promote-ruleset-preflight.js";
import { CLI_HELP_GROUPS } from "../welcome/help-groups.js";
import {
  type GhRunner,
  promoteCommand,
  promotePrViewArgs,
  promoteWaitExitCode,
  runPromoteRules,
  runPromoteWait,
} from "./promote.js";

const OPEN = JSON.stringify({
  state: "OPEN",
  mergedAt: null,
  mergeCommit: null,
  mergeStateStatus: "CLEAN",
  url: "https://github.com/o/r/pull/7",
});
const MERGED = JSON.stringify({
  state: "MERGED",
  mergedAt: "2026-11-07T12:00:00Z",
  mergeCommit: { oid: "abc1234" },
  mergeStateStatus: "UNKNOWN",
  url: "https://github.com/o/r/pull/7",
  headRefOid: "head567",
});
const COMPARE_OK = JSON.stringify({ status: "behind", ahead_by: 0 });
const COMPARE_SQUASH = JSON.stringify({ status: "diverged", ahead_by: 3 });

/** Fake gh: `pr view` answers come from `views` in order (last one repeats); `api .../compare/...` answers `compare`. */
function fakeGh(views: string[], compare: string | Error): ReturnType<typeof vi.fn<GhRunner>> {
  let i = 0;
  return vi.fn<GhRunner>(async (args) => {
    if (args[0] === "api" && String(args[1]).includes("/compare/")) {
      if (compare instanceof Error) throw compare;
      return compare;
    }
    const v = views[Math.min(i, views.length - 1)] ?? OPEN;
    i += 1;
    return v;
  });
}

async function tmpWorkspace(config?: Record<string, unknown>): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "promote-wait-"));
  if (config) {
    await mkdir(path.join(dir, ".cursor", "context"), { recursive: true });
    await writeFile(path.join(dir, ".cursor", "context", "config.json"), JSON.stringify(config));
  }
  return dir;
}

describe("agent-kit promote wait", () => {
  it("is listed in root help and exposes the wait subcommand", () => {
    expect(CLI_HELP_GROUPS.flatMap((g) => g.commands)).toContain("promote");
    expect(Object.keys(promoteCommand.subCommands ?? {})).toEqual(["wait", "rules"]);
  });

  it("reads the PR with gh pr view --json, optionally on another repo", () => {
    expect(promotePrViewArgs(7)).toEqual([
      "pr",
      "view",
      "7",
      "--json",
      "state,mergedAt,mergeCommit,mergeStateStatus,url,headRefOid",
    ]);
    expect(promotePrViewArgs(7, "o/r").slice(-2)).toEqual(["--repo", "o/r"]);
  });

  it("uses the config cap and exits 3 with the Ask when the PR stays open", async () => {
    const cwd = await tmpWorkspace({ promoteMergeWaitMs: 60_000 });
    const runGh = vi.fn<GhRunner>().mockResolvedValue(OPEN);
    const { result, capMs } = await runPromoteWait({ pr: 7, cwd, runGh, sleep: async () => {} });
    expect(capMs).toBe(60_000);
    expect(result.outcome).toBe("timeout");
    expect(promoteWaitExitCode(result)).toBe(3);
    for (const call of runGh.mock.calls) expect(call[0].slice(0, 2)).toEqual(["pr", "view"]);
  });

  it("defaults the cap to 60 minutes when config.json is missing, and exits 0 on a merge commit promote", async () => {
    const cwd = await tmpWorkspace();
    const runGh = fakeGh([OPEN, MERGED], COMPARE_OK);
    const { result, capMs } = await runPromoteWait({ pr: 7, cwd, runGh, sleep: async () => {} });
    expect(capMs).toBe(60 * 60 * 1000);
    expect(result.outcome).toBe("merged");
    expect(result.outcome === "merged" && result.ancestry?.status).toBe("ok");
    expect(runGh).toHaveBeenCalledWith(
      [
        "api",
        "repos/{owner}/{repo}/compare/abc1234...head567",
        "--jq",
        "{status: .status, ahead_by: .ahead_by}",
      ],
      { cwd },
    );
    expect(promoteWaitExitCode(result)).toBe(0);
  });

  it("exits 4 when the promote was squash- or rebase-merged (head not in main's history)", async () => {
    const cwd = await tmpWorkspace();
    const runGh = fakeGh([MERGED], COMPARE_SQUASH);
    const { result } = await runPromoteWait({ pr: 7, cwd, runGh, sleep: async () => {} });
    expect(result.outcome).toBe("merged");
    expect(result.outcome === "merged" && result.ancestry).toEqual({
      status: "squash_or_rebase",
      head: "head567",
      mergeCommit: "abc1234",
      aheadBy: 3,
    });
    expect(promoteWaitExitCode(result)).toBe(4);
  });

  it("exits 4 for a rebase promote (rebased copies, head diverged from main)", async () => {
    const cwd = await tmpWorkspace();
    const runGh = fakeGh([MERGED], JSON.stringify({ status: "diverged", ahead_by: 5 }));
    const { result } = await runPromoteWait({ pr: 7, cwd, runGh, sleep: async () => {} });
    expect(result.outcome === "merged" && result.ancestry?.status).toBe("squash_or_rebase");
    expect(promoteWaitExitCode(result)).toBe(4);
  });

  it("checks ancestry on the --repo it was given", async () => {
    const cwd = await tmpWorkspace();
    const runGh = fakeGh([MERGED], COMPARE_OK);
    await runPromoteWait({ pr: 7, cwd, repo: "o/r", runGh, sleep: async () => {} });
    expect(runGh.mock.calls.map((c) => c[0][1])).toContain("repos/o/r/compare/abc1234...head567");
  });

  it("exits 0 with an unknown ancestry when the compare read fails (step 10 stays the gate)", async () => {
    const cwd = await tmpWorkspace();
    const runGh = fakeGh([MERGED], new Error("HTTP 502"));
    const { result } = await runPromoteWait({ pr: 7, cwd, runGh, sleep: async () => {} });
    expect(result.outcome === "merged" && result.ancestry).toEqual({
      status: "unknown",
      note: "HTTP 502",
    });
    expect(promoteWaitExitCode(result)).toBe(0);
  });

  it("exits 1 for a PR closed without a merge", async () => {
    const cwd = await tmpWorkspace();
    const runGh = vi.fn<GhRunner>().mockResolvedValue(OPEN.replace('"OPEN"', '"CLOSED"'));
    const { result } = await runPromoteWait({ pr: 7, cwd, runGh, sleep: async () => {} });
    expect(promoteWaitExitCode(result)).toBe(1);
  });
});

describe("agent-kit promote rules", () => {
  it("runs gh api in the workspace and returns the parsed rules", async () => {
    const cwd = await tmpWorkspace();
    const runGh = vi
      .fn<GhRunner>()
      .mockResolvedValue(
        JSON.stringify([
          { type: "pull_request", parameters: { require_last_push_approval: true }, ruleset_id: 1 },
        ]),
      );
    const r = await runPromoteRules({ base: "main", cwd, runGh });
    expect(runGh).toHaveBeenCalledWith(["api", "repos/{owner}/{repo}/rules/branches/main"], {
      cwd,
    });
    expect(r.ok).toBe(true);
  });

  it("reads allowed_merge_methods so the caller can warn on a squash or rebase base", async () => {
    const cwd = await tmpWorkspace();
    const runGh = vi.fn<GhRunner>().mockResolvedValue(
      JSON.stringify([
        {
          type: "pull_request",
          parameters: { allowed_merge_methods: ["merge", "squash"] },
          ruleset_id: 9,
        },
      ]),
    );
    const r = await runPromoteRules({ base: "main", cwd, runGh });
    expect(r.ok && findPromoteMergeMethodRisk(r.rules)?.risky).toEqual(["squash"]);
    expect(r.ok && formatRulesetPreflight("main", r)).toContain("ruleset warning (main)");
  });

  it("an API error is a note, never a throw", async () => {
    const cwd = await tmpWorkspace();
    const runGh = vi.fn<GhRunner>().mockRejectedValue(new Error("HTTP 404: Not Found"));
    const r = await runPromoteRules({ base: "main", cwd, runGh });
    expect(r).toEqual({ ok: false, note: "HTTP 404: Not Found" });
  });
});
