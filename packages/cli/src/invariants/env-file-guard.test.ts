import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assessEnvFile } from "./env-file-guard.js";

async function repo(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "agent-kit-env-guard-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
}

describe("assessEnvFile", () => {
  it("is silent with no .env and no .env.example", async () => {
    const r = await assessEnvFile(await repo());
    expect(r.status).toBe("none");
    expect(r.severity).toBe("ok");
  });

  it("hints when .env is absent but .env.example exists", async () => {
    const root = await repo();
    await writeFile(path.join(root, ".env.example"), "TOKEN=<placeholder>\n");
    const r = await assessEnvFile(root);
    expect(r.status).toBe("missing-with-example");
    expect(r.severity).toBe("info");
    expect(r.fix).toContain("cp .env.example .env");
  });

  it("errors when .env is not gitignored", async () => {
    const root = await repo();
    await writeFile(path.join(root, ".env"), "TOKEN=x\n");
    const r = await assessEnvFile(root);
    expect(r.status).toBe("not-ignored");
    expect(r.severity).toBe("error");
  });

  it("errors when .env is tracked, even if later gitignored", async () => {
    const root = await repo();
    await writeFile(path.join(root, ".env"), "TOKEN=x\n");
    execFileSync("git", ["add", "-f", ".env"], { cwd: root });
    await writeFile(path.join(root, ".gitignore"), ".env\n");
    const r = await assessEnvFile(root);
    expect(r.status).toBe("tracked");
    expect(r.severity).toBe("error");
  });

  it("is ok when .env is gitignored and untracked", async () => {
    const root = await repo();
    await writeFile(path.join(root, ".env"), "TOKEN=x\n");
    await writeFile(path.join(root, ".gitignore"), ".env\n");
    const r = await assessEnvFile(root);
    expect(r.status).toBe("ok");
    expect(r.severity).toBe("ok");
  });

  it("does not flag .env outside a git repository", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "agent-kit-env-guard-nogit-"));
    await writeFile(path.join(root, ".env"), "TOKEN=x\n");
    expect((await assessEnvFile(root)).status).toBe("ok");
  });
});
