/**
 * Emits the ERE pattern block of `.cursor/hooks/pre-commit/check-secrets.sh` from
 * `SECRET_PATTERNS` (`ere` fields), so the TS set stays the single source of truth.
 *
 * Usage (from packages/cli): `tsx src/invariants/secrets-hook-emit.ts [--check]`
 * Or from the repo root: `pnpm secrets:hook` / `pnpm secrets:hook:check`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SECRET_PATTERNS } from "./secrets-scan.js";

export const HOOK_REL = ".cursor/hooks/pre-commit/check-secrets.sh";
export const BEGIN_MARK = "# BEGIN GENERATED (secrets-scan.ts)";
export const END_MARK = "# END GENERATED";

/** Shell lines (no markers) assigning `$pattern`, one ERE per SECRET_PATTERNS entry with `ere`. */
export function renderPatternLines(): string {
  const eres = SECRET_PATTERNS.flatMap((p) => (p.ere ? [{ id: p.id, ere: p.ere }] : []));
  for (const { id, ere } of eres) {
    if (ere.includes("'")) throw new Error(`ere for ${id} must not contain a single quote`);
  }
  // Fixed order: AWS/GitHub/PEM/Slack/sk-* first, JSON kv last (matches the historic hook layout).
  const ordered = [
    ...eres.filter((e) => e.id !== "json-secret-kv"),
    ...eres.filter((e) => e.id === "json-secret-kv"),
  ];
  return ordered
    .map(({ id, ere }, i) =>
      i === 0 ? `pattern='${ere}' # ${id}` : `pattern="$pattern"'|${ere}' # ${id}`,
    )
    .join("\n");
}

/** Returns `hookBody` with the generated block replaced; throws if markers are missing. */
export function applyGenerated(hookBody: string): string {
  const a = hookBody.indexOf(BEGIN_MARK);
  const b = hookBody.indexOf(END_MARK);
  if (a < 0 || b < a) throw new Error(`${HOOK_REL}: BEGIN/END GENERATED markers missing`);
  return `${hookBody.slice(0, a)}${BEGIN_MARK}\n${renderPatternLines()}\n${hookBody.slice(b)}`;
}

function main(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(here, "../../../../", HOOK_REL);
  const current = readFileSync(file, "utf8");
  const next = applyGenerated(current);
  if (process.argv.includes("--check")) {
    if (next !== current) {
      console.error(`${HOOK_REL} is stale vs secrets-scan.ts. Run: pnpm secrets:hook`);
      process.exit(1);
    }
    console.log("secrets hook patterns: up to date");
    return;
  }
  if (next !== current) writeFileSync(file, next);
  console.log(next !== current ? `updated ${HOOK_REL}` : "secrets hook patterns: up to date");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
