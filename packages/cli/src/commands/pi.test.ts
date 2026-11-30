import { describe, expect, it } from "vitest";
import {
  type PiRunner,
  type PiRunResult,
  parsePiList,
  piPackageSpec,
  runPiInstall,
  runPiRemove,
  sourcesForPackage,
} from "./pi.js";

const NAME = "@dadado/agent-kit-cli";
const AGENT_DIR = "/scratch/pi-agent";

/** `pi list` output captured from pi 1.6.1 (scratch agent dir), paths shortened. */
const LIST_EMPTY = "No packages installed.\n";
const listUser = (source: string) =>
  `User packages:\n  ${source}\n    ${AGENT_DIR}/npm/node_modules/${NAME}\n`;
const LIST_PROJECT = `Project packages:\n  npm:${NAME}@6.25.0\n    /repo/.pi/npm/node_modules/${NAME}\n`;
/** pi 1.6.1 refusal for `install|remove --local` once an untrusted project has `.pi/settings.json`. */
const NOT_TRUSTED: PiRunResult = {
  code: 1,
  stdout: "",
  stderr: "Project is not trusted. Use --approve to modify local package config.\n",
  missing: false,
};
const ok = (stdout = ""): PiRunResult => ({ code: 0, stdout, stderr: "", missing: false });

function fakePi(listStdout: string, overrides: Partial<Record<string, PiRunResult>> = {}) {
  const calls: string[][] = [];
  const run: PiRunner = async (args) => {
    calls.push(args);
    const override = overrides[args[0] ?? ""];
    if (override) return override;
    return args[0] === "list" ? ok(listStdout) : ok();
  };
  return { run, calls };
}

const base = (
  run: PiRunner,
  extra: { local?: boolean; approve?: boolean; dryRun?: boolean } = {},
) => ({
  local: extra.local ?? false,
  approve: extra.approve ?? false,
  dryRun: extra.dryRun ?? false,
  cwd: "/repo",
  env: { PI_CODING_AGENT_DIR: AGENT_DIR },
  packageName: NAME,
  version: "6.26.0",
  run,
});

describe("parsePiList", () => {
  it("reads user and project sources and skips installed paths", () => {
    const out = parsePiList(`${listUser(`npm:${NAME}@6.25.0`)}${LIST_PROJECT}`);
    expect(out).toEqual({ user: [`npm:${NAME}@6.25.0`], project: [`npm:${NAME}@6.25.0`] });
  });

  it("returns nothing for an empty list", () => {
    expect(parsePiList(LIST_EMPTY)).toEqual({ user: [], project: [] });
  });

  it("matches only this package's npm sources", () => {
    const sources = [
      `npm:${NAME}@6.25.0`,
      `npm:${NAME}-extra@1.0.0`,
      "../local/pkg",
      `npm:${NAME}`,
    ];
    expect(sourcesForPackage(sources, NAME)).toEqual([`npm:${NAME}@6.25.0`, `npm:${NAME}`]);
  });
});

describe("runPiInstall", () => {
  it("installs the pinned spec in user scope and prints the remove line", async () => {
    const { run, calls } = fakePi(LIST_EMPTY);
    const result = await runPiInstall(base(run));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["list"], ["install", piPackageSpec(NAME, "6.26.0")]]);
    expect(result.lines.join("\n")).toContain(`${AGENT_DIR}/settings.json`);
    expect(result.lines.at(-1)).toBe(`Remove with: pi remove npm:${NAME}`);
  });

  it("is a no-op when the exact spec is already configured", async () => {
    const { run, calls } = fakePi(listUser(`npm:${NAME}@6.26.0`));
    const result = await runPiInstall(base(run));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["list"]]);
    expect(result.lines[0]).toMatch(/^Already installed: npm:@dadado\/agent-kit-cli@6\.26\.0/);
  });

  it("replaces another configured version (pi replaces by package name)", async () => {
    const { run, calls } = fakePi(listUser(`npm:${NAME}@6.25.0`));
    const result = await runPiInstall(base(run));
    expect(result.exitCode).toBe(0);
    expect(result.lines[0]).toBe(`Replacing npm:${NAME}@6.25.0 with npm:${NAME}@6.26.0.`);
    expect(calls[1]).toEqual(["install", `npm:${NAME}@6.26.0`]);
  });

  it("--local alone never approves: no list check, plain pi install --local", async () => {
    const { run, calls } = fakePi(listUser(`npm:${NAME}@6.26.0`));
    const result = await runPiInstall(base(run, { local: true }));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["install", "--local", `npm:${NAME}@6.26.0`]]);
    expect(result.lines[0]).toMatch(/^Skipped the already-configured check/);
    expect(result.lines.join("\n")).toContain("/repo/.pi/settings.json");
  });

  it("--local on an untrusted project exits 1 with pi's message and the --approve hint", async () => {
    const { run } = fakePi(LIST_EMPTY, { install: NOT_TRUSTED });
    const result = await runPiInstall(base(run, { local: true }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(
      "Project is not trusted. Use --approve to modify local package config.",
    );
    expect(result.lines.at(-1)).toMatch(
      /^Re-run with --approve .*pi's saved trust stays untouched/,
    );
  });

  it("--local --approve passes --approve through and checks project scope only", async () => {
    // A user-scope entry of the same spec does not count for --local.
    const { run, calls } = fakePi(listUser(`npm:${NAME}@6.26.0`));
    const result = await runPiInstall(base(run, { local: true, approve: true }));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([
      ["list", "--approve"],
      ["install", "--local", "--approve", `npm:${NAME}@6.26.0`],
    ]);
  });

  it("--local --approve is a no-op when the project already has the spec", async () => {
    const { run, calls } = fakePi(LIST_PROJECT);
    const result = await runPiInstall({
      ...base(run, { local: true, approve: true }),
      version: "6.25.0",
    });
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["list", "--approve"]]);
    expect(result.lines[0]).toMatch(/^Already installed/);
  });

  it("--dry-run prints the pi command and runs only pi list", async () => {
    const { run, calls } = fakePi(LIST_EMPTY);
    const result = await runPiInstall(base(run, { dryRun: true }));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["list"]]);
    expect(result.lines[0]).toBe(`Dry run. Would run: pi install npm:${NAME}@6.26.0`);
  });

  it("fails clearly when pi is not on PATH", async () => {
    const { run } = fakePi(LIST_EMPTY, {
      list: { code: null, stdout: "", stderr: "spawn pi ENOENT", missing: true },
    });
    const result = await runPiInstall(base(run));
    expect(result.exitCode).toBe(1);
    expect(result.lines[0]).toMatch(/^pi is not on PATH/);
  });

  it("reports a failed pi install with pi's output", async () => {
    const { run } = fakePi(LIST_EMPTY, {
      install: { code: 1, stdout: "", stderr: "npm error code ETARGET", missing: false },
    });
    const result = await runPiInstall(base(run));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain("npm error code ETARGET");
    expect(result.lines.at(-1)).toBe(`\`pi install npm:${NAME}@6.26.0\` failed (exit 1).`);
  });
});

describe("runPiRemove", () => {
  it("removes the package by name in user scope", async () => {
    const { run, calls } = fakePi(listUser(`npm:${NAME}@6.25.0`));
    const result = await runPiRemove(base(run));
    expect(result.exitCode).toBe(0);
    expect(calls[1]).toEqual(["remove", `npm:${NAME}`]);
    expect(result.lines.at(-1)).toContain(`Removed npm:${NAME} (user scope`);
  });

  it("is a no-op when nothing is configured", async () => {
    const { run, calls } = fakePi(LIST_EMPTY);
    const result = await runPiRemove(base(run));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["list"]]);
    expect(result.lines[0]).toBe(`Not installed in user scope: npm:${NAME}. Nothing to do.`);
  });

  it("--local alone runs pi remove --local and maps pi's not-found to a no-op", async () => {
    const { run, calls } = fakePi(LIST_EMPTY, {
      remove: {
        code: 1,
        stdout: "",
        stderr: `No matching package found for npm:${NAME}\n`,
        missing: false,
      },
    });
    const result = await runPiRemove(base(run, { local: true }));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["remove", "--local", `npm:${NAME}`]]);
    expect(result.lines.at(-1)).toBe(`Not installed in project scope: npm:${NAME}. Nothing to do.`);
  });

  it("--local alone on an untrusted project exits 1 with the --approve hint", async () => {
    const { run } = fakePi(LIST_EMPTY, { remove: NOT_TRUSTED });
    const result = await runPiRemove(base(run, { local: true }));
    expect(result.exitCode).toBe(1);
    expect(result.lines.at(-1)).toMatch(/^Re-run with --approve/);
  });

  it("--local --approve --dry-run prints the approved project remove command", async () => {
    const { run, calls } = fakePi(LIST_PROJECT);
    const result = await runPiRemove(base(run, { local: true, approve: true, dryRun: true }));
    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([["list", "--approve"]]);
    expect(result.lines[0]).toBe(`Dry run. Would run: pi remove --local --approve npm:${NAME}`);
  });
});
