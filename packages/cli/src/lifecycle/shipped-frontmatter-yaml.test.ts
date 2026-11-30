/**
 * Guard: every shipped command, skill and agent file has frontmatter that a strict YAML
 * parser accepts. Hosts with a strict reader (pi 1.6.1 uses `yaml` 2.9) silently drop a
 * prompt template whose frontmatter does not parse, while Cursor and Claude Code tolerate
 * it, so a plain `description: a: b` value ships unnoticed.
 *
 * Out of scope on purpose:
 * - `registry/**` is public-owned since the Phase B cutover (docs/topology-private-public.md);
 *   its fixes land through a public PR, so this guard never reads it, in either repo.
 * - `.cursor/skills/community/**` holds the factory's installed copies of those registry
 *   skills; they refresh from the public registry.
 * - `.cursor/rules/*.mdc` is Cursor's rule dialect (unquoted globs), read only by Cursor.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Strict-parser problems with a file's frontmatter; `[]` when there is none or it parses. */
function frontmatterYamlProblems(raw: string): string[] {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) return [];
  const doc = parseDocument(match[1] ?? "", { prettyErrors: false });
  if (doc.errors.length > 0) return doc.errors.map((e) => e.message.split("\n")[0] ?? e.message);
  const value = doc.toJS() as unknown;
  if (value !== null && (typeof value !== "object" || Array.isArray(value))) {
    return ["frontmatter is not a key/value mapping"];
  }
  return [];
}

async function listMarkdown(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  return (await readdir(dir))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => path.join(dir, f));
}

async function listSkillFiles(dir: string, skip: ReadonlySet<string>): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skip.has(full)) out.push(...(await listSkillFiles(full, skip)));
    } else if (entry.name === "SKILL.md") {
      out.push(full);
    }
  }
  return out.sort();
}

async function shippedFrontmatterFiles(): Promise<string[]> {
  const skillsRoot = path.join(REPO_ROOT, ".cursor/skills");
  return [
    ...(await listMarkdown(path.join(REPO_ROOT, ".cursor/commands"))),
    ...(await listMarkdown(path.join(REPO_ROOT, ".cursor/agents"))),
    // Factory dogfood adapters; private-only, absent in the public mirror.
    ...(await listMarkdown(path.join(REPO_ROOT, ".claude/commands"))),
    ...(await listSkillFiles(skillsRoot, new Set([path.join(skillsRoot, "community")]))),
  ];
}

describe("frontmatterYamlProblems", () => {
  it("rejects an unquoted value holding a `: ` mapping indicator", () => {
    expect(frontmatterYamlProblems("---\ndescription: Cancel a plan: drop it.\n---\n")).not.toEqual(
      [],
    );
  });

  it("accepts the quoted form, plain values and files without frontmatter", () => {
    expect(frontmatterYamlProblems('---\ndescription: "Cancel a plan: drop it."\n---\n')).toEqual(
      [],
    );
    expect(frontmatterYamlProblems("---\nname: x\ndescription: Does the thing.\n---\n")).toEqual(
      [],
    );
    expect(frontmatterYamlProblems("# no frontmatter\n")).toEqual([]);
  });
});

describe("shipped command, skill and agent frontmatter", () => {
  it("parses as YAML with a strict parser (pi drops files that do not)", async () => {
    const files = await shippedFrontmatterFiles();
    expect(files.length).toBeGreaterThan(30);
    const failures: string[] = [];
    for (const file of files) {
      const problems = frontmatterYamlProblems(await readFile(file, "utf8"));
      if (problems.length > 0) {
        failures.push(`${path.relative(REPO_ROOT, file)}: ${problems.join("; ")}`);
      }
    }
    expect(failures, `quote the value (description: "...")\n${failures.join("\n")}`).toEqual([]);
  });
});
