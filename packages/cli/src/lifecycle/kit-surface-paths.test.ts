import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runPathsCommand } from "../commands/paths.js";
import {
  KIT_SURFACE_PATHS_SCHEMA_VERSION,
  resolveKitRoot,
  resolveKitSurfacePaths,
} from "./kit-surface-paths.js";
import { KIT_VERSION } from "./version.js";

/** A git repo fixture: `.git` stops the walk so the temp dir's parents never leak in. */
async function repo(options: { kit: boolean }): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "ak-paths-"));
  await mkdir(path.join(root, ".git"), { recursive: true });
  if (options.kit) {
    await mkdir(path.join(root, ".cursor"), { recursive: true });
    await writeFile(path.join(root, ".cursor", "agent-kit.json"), '{"schemaVersion":1}\n', "utf8");
  }
  return root;
}

async function kitWithSurfaces(): Promise<string> {
  const root = await repo({ kit: true });
  await mkdir(path.join(root, ".cursor", "commands"), { recursive: true });
  await mkdir(path.join(root, ".cursor", "skills", "core", "hitl-gates"), { recursive: true });
  await mkdir(path.join(root, ".cursor", "skills", "community", "sql-postgres"), {
    recursive: true,
  });
  return root;
}

describe("resolveKitRoot", () => {
  it("walks up from a subdirectory to the directory with the kit manifest", async () => {
    const root = await repo({ kit: true });
    const nested = path.join(root, "packages", "app", "src");
    await mkdir(nested, { recursive: true });
    expect(await resolveKitRoot(nested)).toBe(root);
    expect(await resolveKitRoot(root)).toBe(root);
  });

  it("returns null in a git repo without the manifest", async () => {
    expect(await resolveKitRoot(await repo({ kit: false }))).toBeNull();
  });

  it("stops at a nested git root: a repo inside a kit checkout does not inherit the kit", async () => {
    const root = await repo({ kit: true });
    const inner = path.join(root, "vendor", "other");
    await mkdir(path.join(inner, ".git"), { recursive: true });
    expect(await resolveKitRoot(path.join(inner))).toBeNull();
  });
});

describe("resolveKitSurfacePaths", () => {
  it("returns absolute root, command dir and only the skill dirs that exist, in order", async () => {
    const root = await kitWithSurfaces();
    await mkdir(path.join(root, ".cursor", "skills", "domain"), { recursive: true });
    expect(await resolveKitSurfacePaths(path.join(root, ".cursor"))).toEqual({
      schemaVersion: KIT_SURFACE_PATHS_SCHEMA_VERSION,
      kitVersion: KIT_VERSION,
      root,
      commands: path.join(root, ".cursor", "commands"),
      skills: [
        path.join(root, ".cursor", "skills", "core"),
        path.join(root, ".cursor", "skills", "domain"),
        path.join(root, ".cursor", "skills", "community"),
      ],
    });
  });

  it("drops missing skill dirs and reports a missing command dir as null", async () => {
    const root = await repo({ kit: true });
    await mkdir(path.join(root, ".cursor", "skills", "core"), { recursive: true });
    await writeFile(path.join(root, ".cursor", "skills", "domain"), "not a dir", "utf8");
    const paths = await resolveKitSurfacePaths(root);
    expect(paths?.commands).toBeNull();
    expect(paths?.skills).toEqual([path.join(root, ".cursor", "skills", "core")]);
  });

  it("returns null outside a kit", async () => {
    expect(await resolveKitSurfacePaths(await repo({ kit: false }))).toBeNull();
  });
});

describe("runPathsCommand (agent-kit paths)", () => {
  it("--json prints the versioned shape with absolute paths and exits 0", async () => {
    const root = await kitWithSurfaces();
    const result = await runPathsCommand(root, true);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    const parsed = JSON.parse(result.stdout);
    expect(Object.keys(parsed)).toEqual([
      "schemaVersion",
      "kitVersion",
      "root",
      "commands",
      "skills",
    ]);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.root).toBe(root);
    expect(parsed.commands).toBe(path.join(root, ".cursor", "commands"));
    expect(parsed.skills).toEqual([
      path.join(root, ".cursor", "skills", "core"),
      path.join(root, ".cursor", "skills", "community"),
    ]);
    for (const p of [parsed.root, parsed.commands, ...parsed.skills]) {
      expect(path.isAbsolute(p)).toBe(true);
    }
  });

  it("without --json prints one line per field", async () => {
    const root = await kitWithSurfaces();
    const result = await runPathsCommand(root, false);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.split("\n")).toEqual([
      `root: ${root}`,
      `commands: ${path.join(root, ".cursor", "commands")}`,
      `skills: ${path.join(root, ".cursor", "skills", "core")}, ${path.join(root, ".cursor", "skills", "community")}`,
    ]);
  });

  it("non-kit dir: exit 1, reason on stderr, nothing on stdout (no JSON)", async () => {
    const dir = await repo({ kit: false });
    for (const json of [true, false]) {
      const result = await runPathsCommand(dir, json);
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("No Agent Kit here");
      expect(result.stderr).toContain(dir);
      expect(result.stderr).toContain("--cwd");
    }
  });
});
