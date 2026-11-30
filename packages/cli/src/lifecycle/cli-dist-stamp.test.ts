import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assessCliDistFreshness,
  CLI_BUILD_STAMP_FILE,
  computeCliBuildStamp,
  describeCliDistFreshness,
  factoryRootFromScript,
  type GitRunner,
  readCliBuildStamp,
  writeCliBuildStamp,
} from "./cli-dist-stamp.js";

const SHA = "a".repeat(40);
const NOW = () => new Date("2026-11-30T12:00:00.000Z");

function fakeGit(answers: Record<string, string | null>): GitRunner & { calls: string[][] } {
  const calls: string[][] = [];
  const fn = (async (_cwd: string, args: string[]) => {
    calls.push(args);
    const key = args[0] ?? "";
    return key in answers ? (answers[key] ?? null) : null;
  }) as GitRunner & { calls: string[][] };
  fn.calls = calls;
  return fn;
}

let root: string;
let cliDir: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "ak-dist-stamp-"));
  cliDir = path.join(root, "packages", "cli");
  await mkdir(path.join(cliDir, "dist"), { recursive: true });
  await mkdir(path.join(cliDir, "src"), { recursive: true });
  await writeFile(path.join(cliDir, "dist", "index.js"), "// built\n");
  await writeFile(
    path.join(cliDir, "package.json"),
    JSON.stringify({ name: "@dadado/agent-kit-cli" }),
  );
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("computeCliBuildStamp", () => {
  it("records the newest src commit and a clean tree", async () => {
    const git = fakeGit({ log: `${SHA}\n`, status: "" });
    const stamp = await computeCliBuildStamp(cliDir, { git, now: NOW });
    expect(stamp).toEqual({
      schemaVersion: 1,
      sourceCommit: SHA,
      sourceDirty: false,
      builtAt: "2026-11-30T12:00:00.000Z",
    });
    expect(git.calls[0]).toEqual(["log", "-1", "--format=%H", "--", "src"]);
  });

  it("flags uncommitted src changes", async () => {
    const git = fakeGit({ log: SHA, status: " M src/index.ts\n" });
    expect((await computeCliBuildStamp(cliDir, { git, now: NOW })).sourceDirty).toBe(true);
  });

  it("without git the source is unknown and nothing throws", async () => {
    const git = fakeGit({});
    const stamp = await computeCliBuildStamp(cliDir, { git, now: NOW });
    expect(stamp.sourceCommit).toBeNull();
    expect(stamp.sourceDirty).toBeNull();
  });
});

describe("writeCliBuildStamp / readCliBuildStamp", () => {
  it("round-trips through dist/build-stamp.json", async () => {
    await writeCliBuildStamp(cliDir, { git: fakeGit({ log: SHA, status: "" }), now: NOW });
    const raw = JSON.parse(await readFile(path.join(cliDir, "dist", CLI_BUILD_STAMP_FILE), "utf8"));
    expect(raw.sourceCommit).toBe(SHA);
    expect(await readCliBuildStamp(path.join(cliDir, "dist"))).toEqual(raw);
  });

  it("returns null instead of throwing when dist is missing", async () => {
    await rm(path.join(cliDir, "dist"), { recursive: true });
    expect(await writeCliBuildStamp(cliDir, { git: fakeGit({}), now: NOW })).toBeNull();
  });

  it("reads a garbage stamp as null", async () => {
    await writeFile(path.join(cliDir, "dist", CLI_BUILD_STAMP_FILE), "not json");
    expect(await readCliBuildStamp(path.join(cliDir, "dist"))).toBeNull();
  });
});

describe("assessCliDistFreshness", () => {
  async function stamp(sourceCommit: string | null): Promise<void> {
    await writeFile(
      path.join(cliDir, "dist", CLI_BUILD_STAMP_FILE),
      JSON.stringify({ schemaVersion: 1, sourceCommit, sourceDirty: false, builtAt: "x" }),
    );
  }

  it("fresh when src has no commits after the stamp", async () => {
    await stamp(SHA);
    const git = fakeGit({ "rev-list": "0\n" });
    expect(await assessCliDistFreshness(root, { git })).toEqual({ state: "fresh" });
    expect(git.calls).toEqual([["rev-list", "--count", `${SHA}..HEAD`, "--", "src"]]);
    expect(describeCliDistFreshness({ state: "fresh" })).toBeNull();
  });

  it("stale names the short sha and the commit count", async () => {
    await stamp(SHA);
    const f = await assessCliDistFreshness(root, { git: fakeGit({ "rev-list": "3\n" }) });
    expect(f).toEqual({ state: "stale", sourceCommit: SHA, ahead: 3 });
    expect(describeCliDistFreshness(f)).toBe(
      "packages/cli/dist was built from aaaaaaaa and packages/cli/src is 3 commits ahead",
    );
  });

  it("a missing stamp counts as stale with its own wording and no git call", async () => {
    const git = fakeGit({});
    const f = await assessCliDistFreshness(root, { git });
    expect(f).toEqual({ state: "missing" });
    expect(git.calls).toEqual([]);
    expect(describeCliDistFreshness(f)).toMatch(/has no build stamp/);
  });

  it("a stamp without a source commit is reported as unknown source", async () => {
    await stamp(null);
    const f = await assessCliDistFreshness(root, { git: fakeGit({}) });
    expect(f).toEqual({ state: "unknown-source" });
    expect(describeCliDistFreshness(f)).toMatch(/without git history/);
  });

  it("git failure says nothing (fail-open)", async () => {
    await stamp(SHA);
    expect(await assessCliDistFreshness(root, { git: fakeGit({}) })).toBeNull();
  });

  it("a consumer root (no packages/cli/src) says nothing", async () => {
    await rm(path.join(cliDir, "src"), { recursive: true });
    expect(await assessCliDistFreshness(root, { git: fakeGit({}) })).toBeNull();
  });

  it("a consumer monorepo's own packages/cli says nothing", async () => {
    await writeFile(path.join(cliDir, "package.json"), JSON.stringify({ name: "acme-cli" }));
    expect(await assessCliDistFreshness(root, { git: fakeGit({ "rev-list": "4" }) })).toBeNull();
  });

  it("no dist says nothing", async () => {
    await rm(path.join(cliDir, "dist"), { recursive: true });
    expect(await assessCliDistFreshness(root, { git: fakeGit({}) })).toBeNull();
  });
});

describe("factoryRootFromScript", () => {
  it("returns the root for <root>/packages/cli/dist/index.js", () => {
    expect(factoryRootFromScript(path.join(root, "packages", "cli", "dist", "index.js"))).toBe(
      root,
    );
  });
  it("ignores a global or node_modules CLI and tsx from src", () => {
    expect(
      factoryRootFromScript("/usr/lib/node_modules/@dadado/agent-kit-cli/dist/index.js"),
    ).toBeNull();
    expect(factoryRootFromScript(path.join(root, "packages", "cli", "src", "index.ts"))).toBeNull();
    expect(factoryRootFromScript(undefined)).toBeNull();
  });
});
