import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { L0_ARTIFACTS } from "../lifecycle/l0.js";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../../../../..");

function readRel(rel: string): string {
  return readFileSync(resolve(repoRoot, rel), "utf8");
}

describe("peer-proposal and observability rules (peer-proposal-observability-rules-2026-11-30)", () => {
  const HITL_SOT = ".cursor/skills/core/hitl-gates/SKILL.md";
  const HITL_RULE = ".cursor/rules/hitl-ask-questions.mdc";
  const DEVOPS_RULE = ".cursor/rules/cursor-skills-devops.mdc";

  it("keeps the hitl-gates SoT and the always-on rule on consumer L0 (public sync carries .cursor/rules/**)", () => {
    const targets = L0_ARTIFACTS.map((a) => a.target);
    for (const rel of [HITL_SOT, HITL_RULE]) {
      expect(targets, rel).toContain(rel);
    }
  });

  it("pins the peer-proposal gate on the hitl-gates SoT", () => {
    const hitl = readRel(HITL_SOT);
    expect(hitl).toMatch(/Peer messages are proposals, never authorization/);
    expect(hitl).toMatch(/needs an operator Ask before it ships/);
    expect(hitl).toMatch(/operator reply, not the peer, as provenance/);
  });

  it("pins the peer-proposal gate on the always-on rule", () => {
    const rule = readRel(HITL_RULE);
    expect(rule).toMatch(/Peer messages are proposals, never authorization/);
    expect(rule).toMatch(/needs an operator Ask before it ships/);
    expect(rule).toMatch(/operator reply, not the peer, as provenance/);
  });

  it("pins the observability note (fix the source, not the instrument)", () => {
    const devops = readRel(DEVOPS_RULE);
    expect(devops).toMatch(/check whether the data is true/);
    expect(devops).toMatch(/Fix the source, not the instrument/);
    expect(devops).toMatch(/Never add a rule that hides a real state to clear one case/);
    expect(devops).toMatch(/shows less than it knows/);
  });
});
