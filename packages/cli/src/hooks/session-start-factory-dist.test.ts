import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CLI_BUILD_STAMP_FILE,
  type GitRunner,
  writeCliBuildStamp,
} from "../lifecycle/cli-dist-stamp.js";
import { buildSessionStartAdditionalContext, factoryCliDistSection } from "./session-start.js";

const SHA = "b".repeat(40);
const noRoster = async (): Promise<never> => {
  throw new Error("no roster in tests");
};
const gitAnswering =
  (revList: string | null): GitRunner =>
  async () =>
    revList;

let root: string;
let cliDir: string;
let script: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "ak-ss-dist-"));
  cliDir = path.join(root, "packages", "cli");
  await mkdir(path.join(cliDir, "dist"), { recursive: true });
  await mkdir(path.join(cliDir, "src"), { recursive: true });
  script = path.join(cliDir, "dist", "index.js");
  await writeFile(script, "// built\n");
  await writeFile(
    path.join(cliDir, "package.json"),
    JSON.stringify({ name: "@dadado/agent-kit-cli" }),
  );
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function stamp(sourceCommit: string | null): Promise<void> {
  await writeFile(
    path.join(cliDir, "dist", CLI_BUILD_STAMP_FILE),
    JSON.stringify({ schemaVersion: 1, sourceCommit, sourceDirty: false, builtAt: "x" }),
  );
}

describe("factoryCliDistSection", () => {
  it("fresh dist: no line", async () => {
    await stamp(SHA);
    expect(await factoryCliDistSection(script, { git: gitAnswering("0\n") })).toBeNull();
  });

  it("stale dist: one line with the short sha, the gap and the fix", async () => {
    await stamp(SHA);
    expect(await factoryCliDistSection(script, { git: gitAnswering("2\n") })).toBe(
      "Factory hooks: packages/cli/dist was built from bbbbbbbb and packages/cli/src is 2 commits ahead; run `pnpm build` in packages/cli.",
    );
  });

  it("missing stamp: own wording, same fix", async () => {
    const line = await factoryCliDistSection(script, { git: gitAnswering(null) });
    expect(line).toMatch(/^Factory hooks: packages\/cli\/dist has no build stamp/);
    expect(line).toMatch(/run `pnpm build` in packages\/cli\.$/);
  });

  it("no git: no line (fail-open)", async () => {
    await stamp(SHA);
    expect(await factoryCliDistSection(script, { git: gitAnswering(null) })).toBeNull();
  });

  it("not the project dist (global CLI, consumer, tsx): no line and no git call", async () => {
    let called = false;
    const git: GitRunner = async () => {
      called = true;
      return "5";
    };
    expect(await factoryCliDistSection("/usr/local/bin/agent-kit", { git })).toBeNull();
    expect(await factoryCliDistSection(undefined, { git })).toBeNull();
    expect(called).toBe(false);
  });

  it("consumer layout (dist without packages/cli/src): no line", async () => {
    await rm(path.join(cliDir, "src"), { recursive: true });
    expect(await factoryCliDistSection(script, { git: gitAnswering("5") })).toBeNull();
  });
});

describe("buildSessionStartAdditionalContext factory dist line", () => {
  it("adds the line when the running script is a stale project dist", async () => {
    await stamp(SHA);
    const { additional_context } = await buildSessionStartAdditionalContext(
      root,
      {},
      { cliScript: script, git: gitAnswering("3"), liveRoster: noRoster },
    );
    expect(additional_context).toContain("packages/cli/src is 3 commits ahead");
  });

  it("says nothing when cliScript is null", async () => {
    const { additional_context } = await buildSessionStartAdditionalContext(
      root,
      {},
      { cliScript: null, liveRoster: noRoster },
    );
    expect(additional_context).not.toContain("Factory hooks:");
  });
});

describe("real git: stale after a src commit, gone after rebuild", () => {
  function git(...args: string[]): string {
    return execFileSync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: root, encoding: "utf8" },
    );
  }

  it("fresh -> stale -> fresh", async () => {
    git("init", "-q");
    await writeFile(path.join(cliDir, "src", "a.ts"), "export {};\n");
    git("add", "packages/cli/src");
    git("commit", "-q", "-m", "one");
    await writeCliBuildStamp(cliDir);
    expect(await factoryCliDistSection(script)).toBeNull();

    await writeFile(path.join(cliDir, "src", "a.ts"), "export const x = 1;\n");
    git("commit", "-q", "-am", "two");
    expect(await factoryCliDistSection(script)).toMatch(/src is 1 commit ahead/);

    await writeCliBuildStamp(cliDir);
    expect(await factoryCliDistSection(script)).toBeNull();
  });
});
