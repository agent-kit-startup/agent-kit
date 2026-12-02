import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { applyGenerated, renderPatternLines } from "./secrets-hook-emit.js";
import { SECRET_PATTERNS, scanTextForSecrets } from "./secrets-scan.js";

const repoRoot = resolve(import.meta.dirname, "../../../..");
const hook = readFileSync(resolve(repoRoot, ".cursor/hooks/pre-commit/check-secrets.sh"), "utf8");

// Built at runtime so this file never contains a literal token shape.
const samples: Record<string, string> = {
  "aws-access-key": `AK${"IA"}${"ABCDEFGHIJKLMNOP"}`,
  "github-pat": `gh${"p"}_${"a".repeat(36)}`,
  "pem-private-key": `-----BEGIN RSA ${"PRIVATE"} KEY-----`,
  "slack-token": `xo${"xb"}-${"1234567890"}ab`,
  "sk-hyphenated-vendor": `key: s${"k"}-ant-${"a1b2c3d4e5f6g7h8i9"}`,
  "openai-sk": `key: s${"k"}-${"A1b2C3d4E5f6G7h8I9j0"}`,
  "json-secret-kv": `{"api${"Key"}": "${"Zk3p9Qw7Lm2Rt8Vb"}"}`,
};

function hookGrep(line: string): boolean {
  return spawnSync("grep", ["-E", "-e", renderEre(), "-"], { input: `${line}\n` }).status === 0;
}

function renderEre(): string {
  // Evaluate the generated shell lines exactly as the hook does.
  const r = spawnSync("sh", ["-c", `${renderPatternLines()}\nprintf %s "$pattern"`]);
  return r.stdout.toString();
}

describe("check-secrets.sh generated block", () => {
  it("is in sync with SECRET_PATTERNS (run `pnpm secrets:hook` on failure)", () => {
    expect(applyGenerated(hook)).toBe(hook);
  });

  it("covers exactly the patterns that carry an ere field", () => {
    const ids = SECRET_PATTERNS.filter((p) => p.ere).map((p) => p.id);
    expect(ids.sort()).toEqual(Object.keys(samples).sort());
    expect(SECRET_PATTERNS.filter((p) => !p.ere).map((p) => p.id)).toEqual([
      "env-assignment",
      "env-full-line",
    ]);
  });

  it("TS and generated ERE agree on every sample and on benign text", () => {
    for (const [id, text] of Object.entries(samples)) {
      expect(
        scanTextForSecrets(text).some((h) => h.patternId === id),
        `ts ${id}`,
      ).toBe(true);
      expect(hookGrep(text), `ere ${id}`).toBe(true);
    }
    for (const benign of ["run-task-in-background-with-long-name", "const x = 1;", "sk-short"]) {
      expect(hookGrep(benign), benign).toBe(false);
    }
  });
});
