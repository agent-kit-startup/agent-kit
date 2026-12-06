import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../../../../..");
const read = (rel: string) => readFileSync(resolve(repoRoot, rel), "utf8");

/**
 * Docs-contract: /dogfood refuses the factory lane in a checkout another system owns
 * (a mirror or CI copy of the factory repo), and the headless CLI applies the same guard.
 * The guard sits before both factory signals (origin, `dogfood/` at root), which every
 * clone of the factory repo matches. Origin: memory
 * errors/2026-12-04_dogfood-factory-lane-matches-any-clone.md (a mirror checkout with a
 * `no-push://` pushurl took the factory lane; the next mirror sync aborted for ~48 h).
 */
describe("docs-contract: /dogfood foreign-checkout guard", () => {
  const l0 = read(".cursor/commands/dogfood.md");
  const cli = read("packages/cli/src/lifecycle/dogfood-file.ts");

  it("Hard stop 1 lists the foreign checkout before the factory lane", () => {
    const foreign = l0.indexOf("**Foreign checkout (checked first)**");
    const factory = l0.indexOf("**Factory lane**");
    expect(foreign).toBeGreaterThan(-1);
    expect(foreign).toBeLessThan(factory);
  });

  it("names the pushurl sentinel read (not `get-url --push`) and the write bit", () => {
    expect(l0).toContain("`git config --get-all remote.origin.pushurl` starts with `no-push`");
    expect(l0).not.toMatch(/get-url --push/);
    expect(l0).toMatch(/lacks the write bit/);
  });

  it("refusal asks with fixed labels and a read-only tree only stops", () => {
    expect(l0).toContain("Ask `File to .cursor/dogfood/ (gitignored)` / `Stop`");
    expect(l0).toMatch(/a read-only tree only stops/);
  });

  it("Step 1 checks the foreign checkout (item 0) before the factory signals", () => {
    const step1 = l0.slice(l0.indexOf("### Step 1: Determine lane"), l0.indexOf("### Step 2"));
    const zero = step1.indexOf("0. Foreign checkout");
    expect(zero).toBeGreaterThan(-1);
    expect(zero).toBeLessThan(step1.indexOf("1. `git remote get-url origin`"));
  });

  it("the headless CLI applies the same guard and the doc names its refusal status", () => {
    expect(l0).toContain("`refused-foreign-checkout`");
    expect(cli).toMatch(/"--get-all", `remote\.\$\{name\}\.pushurl`/);
    expect(cli).toContain("/^no-push/i");
    expect(cli).toMatch(/if \(factoryLike\) return \(await detectForeignCheckout\(root, deps\)\)/);
    expect(cli).toContain('"refused-foreign-checkout"');
  });
});
