/**
 * Promote preflight: read the branch rules that apply to the promote base
 * (`gh api repos/<owner>/<repo>/rules/branches/<base>`) and name every rule
 * parameter the kit has no model for.
 *
 * GitHub can refuse a merge for a ruleset reason while `gh` reports
 * `MERGEABLE`/`CLEAN` and every check is green; the merge-state fields do not
 * name the rule (PR #1386, 2026-11-02:
 * `pull_request.require_extra_approval_for_unattributed_changes: true`).
 * Advisory only: any failure (no `gh`, no auth, offline, API error) is one
 * note line, never a block.
 */

export type BranchRule = {
  type: string;
  parameters?: Record<string, unknown>;
  rulesetId?: number;
};

/** Rule types whose meaning the promote routine handles (PR-only base, no force push, required checks). */
export const MODELED_RULE_TYPES: ReadonlySet<string> = new Set([
  "deletion",
  "non_fast_forward",
  "pull_request",
  "required_status_checks",
]);

/**
 * Parameters the kit models, with the values it handles. The promote PR is
 * merged by the operator with no second reviewer, so a nonzero approval count
 * is not handled. Any parameter outside this table is printed when its value
 * restricts the merge (true, a nonzero number, a non-empty list or string).
 */
export const MODELED_RULE_PARAMETERS: Readonly<Record<string, (value: unknown) => boolean>> = {
  "pull_request.required_approving_review_count": (v) => v === 0,
  "pull_request.allowed_merge_methods": () => true,
  "pull_request.dismiss_stale_reviews_on_push": () => true,
  "required_status_checks.required_status_checks": () => true,
  "required_status_checks.strict_required_status_checks_policy": () => true,
  "required_status_checks.do_not_enforce_on_create": () => true,
};

export type UnmodeledRuleParameter = {
  /** `<rule type>.<parameter>`, or the bare rule type for an unmodeled rule. */
  name: string;
  value?: unknown;
  rulesetId?: number;
};

export type RulesetPreflight = { ok: true; rules: BranchRule[] } | { ok: false; note: string };

/** Parse the `rules/branches/<base>` array; null when it is not one. */
export function parseBranchRules(json: string): BranchRule[] | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const rules: BranchRule[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") return null;
    const o = item as Record<string, unknown>;
    if (typeof o.type !== "string" || !o.type) return null;
    const rule: BranchRule = { type: o.type };
    if (o.parameters && typeof o.parameters === "object" && !Array.isArray(o.parameters)) {
      rule.parameters = o.parameters as Record<string, unknown>;
    }
    if (typeof o.ruleset_id === "number") rule.rulesetId = o.ruleset_id;
    rules.push(rule);
  }
  return rules;
}

function restricts(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") return Object.keys(value).length > 0;
  return false;
}

/** Unmodeled rule types, plus parameters outside the model (or outside its handled values). */
export function findUnmodeledRuleParameters(
  rules: readonly BranchRule[],
): UnmodeledRuleParameter[] {
  const out: UnmodeledRuleParameter[] = [];
  const seen = new Set<string>();
  const push = (u: UnmodeledRuleParameter) => {
    const key = `${u.name}@${u.rulesetId ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(u);
  };
  for (const rule of rules) {
    if (!MODELED_RULE_TYPES.has(rule.type)) {
      push({ name: rule.type, rulesetId: rule.rulesetId });
      continue;
    }
    for (const [param, value] of Object.entries(rule.parameters ?? {})) {
      const name = `${rule.type}.${param}`;
      const handled = MODELED_RULE_PARAMETERS[name];
      const unmodeled = handled ? !handled(value) : restricts(value);
      if (unmodeled) push({ name, value, rulesetId: rule.rulesetId });
    }
  }
  return out;
}

/** Merge methods that drop the PR head from the base history (no merge commit). */
export const PROMOTE_RISKY_MERGE_METHODS: readonly string[] = ["squash", "rebase"];

export type PromoteMergeMethodRisk = {
  /** Methods every `pull_request` rule on the base allows (rulesets intersect). */
  allowed: string[];
  /** `squash` and/or `rebase` when the base allows them; empty = merge commit only. */
  risky: string[];
  rulesetIds: number[];
};

/**
 * Merge methods the base rules allow for the promote PR. A squash or rebase
 * promote leaves `staging` out of `main`'s history, so the staging
 * fast-forward sync cannot run (memory
 * `errors/2026-12-01_promote-wait-blind-to-squash-promote.md`). Null when no
 * `pull_request` rule lists `allowed_merge_methods` (repository settings decide).
 */
export function findPromoteMergeMethodRisk(
  rules: readonly BranchRule[],
): PromoteMergeMethodRisk | null {
  let allowed: string[] | null = null;
  const rulesetIds: number[] = [];
  for (const rule of rules) {
    if (rule.type !== "pull_request") continue;
    const methods = rule.parameters?.allowed_merge_methods;
    if (!Array.isArray(methods)) continue;
    const list = methods.filter((m): m is string => typeof m === "string");
    allowed = allowed === null ? [...new Set(list)] : allowed.filter((m) => list.includes(m));
    if (rule.rulesetId !== undefined && !rulesetIds.includes(rule.rulesetId)) {
      rulesetIds.push(rule.rulesetId);
    }
  }
  if (allowed === null) return null;
  const risky = PROMOTE_RISKY_MERGE_METHODS.filter((m) => allowed.includes(m));
  return { allowed, risky, rulesetIds };
}

/** One warning line when the base allows a squash or rebase promote; null otherwise. */
export function formatPromoteMergeMethodWarning(
  base: string,
  rules: readonly BranchRule[],
): string | null {
  const risk = findPromoteMergeMethodRisk(rules);
  if (!risk || risk.risky.length === 0) return null;
  const ruleset =
    risk.rulesetIds.length === 0
      ? ""
      : ` (ruleset${risk.rulesetIds.length > 1 ? "s" : ""} ${risk.rulesetIds.join(", ")})`;
  return `ruleset warning (${base}): pull_request.allowed_merge_methods = ${JSON.stringify(risk.allowed)}${ruleset} allows ${risk.risky.join(" and ")}; a squash or rebase promote drops the promote PR head from ${base}'s history, so the staging fast-forward sync after it cannot run. Merge the promote PR with a merge commit; restricting ${base} to merge commits is the operator's ruleset change.`;
}

/** Advisory text: one line per unmodeled parameter (or one ok line), plus the merge-method warning, or one note line. */
export function formatRulesetPreflight(base: string, result: RulesetPreflight): string {
  if (!result.ok) {
    return `ruleset preflight (${base}): skipped (${result.note}); advisory only, not a blocker.\n`;
  }
  const warning = formatPromoteMergeMethodWarning(base, result.rules);
  const tail = warning ? `${warning}\n` : "";
  const unmodeled = findUnmodeledRuleParameters(result.rules);
  if (unmodeled.length === 0) {
    return `ruleset preflight (${base}): every rule parameter is modeled by the kit.\n${tail}`;
  }
  return `${unmodeled
    .map((u) => {
      const value = u.value === undefined ? "" : ` = ${JSON.stringify(u.value)}`;
      const ruleset = u.rulesetId === undefined ? "" : ` (ruleset ${u.rulesetId})`;
      return `ruleset advisory (${base}): ${u.name}${value}${ruleset} has no model in the kit; GitHub may refuse the merge while it reports CLEAN.`;
    })
    .join("\n")}\n${tail}`;
}

export type GhApiRunner = (args: string[]) => Promise<string>;

function failureNote(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "ENOENT") return "gh not found";
  const msg = err instanceof Error ? err.message : String(err);
  const first = msg.split(/\r?\n/).find((l) => l.trim()) ?? "gh api failed";
  return first.trim().slice(0, 200);
}

/** Read the base branch rules with `gh api`. Never throws. */
export async function rulesetPreflightFromGh(opts: {
  base: string;
  repo?: string;
  runGh: GhApiRunner;
}): Promise<RulesetPreflight> {
  const repo = opts.repo ?? "{owner}/{repo}";
  let stdout: string;
  try {
    stdout = await opts.runGh([
      "api",
      `repos/${repo}/rules/branches/${encodeURIComponent(opts.base)}`,
    ]);
  } catch (err) {
    return { ok: false, note: failureNote(err) };
  }
  const rules = parseBranchRules(stdout);
  if (!rules) return { ok: false, note: "unreadable rules response" };
  return { ok: true, rules };
}
