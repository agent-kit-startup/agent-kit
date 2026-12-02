/** Prompt / text secrets scan (fail-open at hook; loud via doctor). */

export interface SecretHit {
  patternId: string;
  excerpt: string;
}

const CITE = "agent-kit guard prompt (docs/cursor-native-audit.md)";

const PLACEHOLDER_VALUE =
  /x{3,}|example|changeme|dummy|test|placeholder|your[_-]|<|\$\{|\$\(|\{\{/i;

/**
 * Prompt-leak pattern set. Its relationship to pre-commit `check-secrets` is
 * **one-way**: this set is a strict superset of the hook, never a mirror of it.
 *
 * `.cursor/hooks/pre-commit/check-secrets.sh` embeds the patterns that carry an `ere` field,
 * **generated from this file** (`pnpm secrets:hook`; `pnpm secrets:hook:check` and the parity
 * test fail on drift) between its BEGIN/END GENERATED markers. It greps lines added by the staged diff (every
 * path) for the ERE equivalents of `json-secret-kv` (case-sensitive there), `aws-access-key`,
 * `github-pat`, `pem-private-key`, `slack-token`, `sk-hyphenated-vendor` and `openai-sk`.
 * Only `env-assignment` and `env-full-line` have **no** pre-commit counterpart (too noisy for commits). A clean
 * `guard prompt` result is not evidence that a commit would be blocked downstream.
 *
 * `secrets-scan.test.ts` pins this sentence against the hook file: widening
 * `check-secrets.sh` must update the test and this comment in the same change.
 */
export const SECRET_PATTERNS: Array<{
  id: string;
  re: RegExp;
  /** Optional post-filter on a regex match (e.g. placeholder rejection). */
  accept?: (m: RegExpExecArray) => boolean;
  /**
   * ERE (POSIX, `grep -E`) form emitted into the pre-commit hook by `secrets-hook-emit.ts`.
   * Present only on patterns the hook enforces; absent = prompt-scan only.
   */
  ere?: string;
}> = [
  {
    id: "json-secret-kv",
    re: /"(password|apiKey|api_key|secret|token|auth)"\s*:\s*"[^"]{12,}"/i,
    // Case-sensitive in the hook (no -i), unlike the prompt scan.
    ere: '"(password|apiKey|api_key|secret|token|auth)"[[:space:]]*:[[:space:]]*"[^"]{12,}"',
  },
  {
    id: "env-assignment",
    re: /\b(?:API_KEY|SECRET|PASSWORD|TOKEN|ACCESS_KEY|PRIVATE_KEY)\s*=\s*['"]?[^\s'"]{12,}/i,
  },
  {
    // Whole-line `NAME=value` where NAME merely *contains* a secret word (`HOSTINGER_API_TOKEN`):
    // `env-assignment`'s word boundary cannot match inside `_TOKEN`. Placeholder-looking values are skipped.
    id: "env-full-line",
    re: /^[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|API_KEY|PASSWORD|PRIVATE)[A-Z0-9_]*[ \t]*=[ \t]*['"]?([^\s'"]{16,})/m,
    accept: (m) => !PLACEHOLDER_VALUE.test(m[1] ?? ""),
  },
  {
    id: "aws-access-key",
    re: /\bAKIA[0-9A-Z]{16}\b/,
    ere: "AKIA[0-9A-Z]{16}",
  },
  {
    // Classic (`ghp_`), OAuth (`gho_`), user-to-server (`ghu_`), server-to-server
    // (`ghs_`), refresh (`ghr_`) and fine-grained (`github_pat_`) tokens.
    id: "github-pat",
    re: /\b(?:gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/,
    ere: "gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{22,}",
  },
  {
    id: "pem-private-key",
    re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
    ere: "-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----",
  },
  {
    id: "slack-token",
    re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/,
    ere: "xox[abposr]-[A-Za-z0-9-]{10,}",
  },
  // Hyphenated vendor keys (`sk-ant-api03-…`, `sk-proj-…`) cannot be matched by
  // `openai-sk`: its body class excludes `-`, so it stops at the first separator.
  // Listed before `openai-sk`; the two cannot both hit the same span.
  {
    id: "sk-hyphenated-vendor",
    re: /\bsk-[A-Za-z0-9]{2,12}-[A-Za-z0-9_-]{16,}\b/,
    // sk- keys need a non-word char before them, so kebab-case like run-task-in-... passes.
    ere: "(^|[^A-Za-z0-9_])sk-[A-Za-z0-9]{2,12}-[A-Za-z0-9_-]{16,}",
  },
  {
    // Single-segment `sk-` bodies only (no `-` in the class) — see `sk-hyphenated-vendor`.
    id: "openai-sk",
    re: /\bsk-[A-Za-z0-9]{20,}\b/,
    ere: "(^|[^A-Za-z0-9_])sk-[A-Za-z0-9]{20,}",
  },
];

function maskSecretExcerpt(raw: string): string {
  return (
    raw
      // Body class keeps `-` so hyphenated vendor keys (`sk-ant-api03-…`) are masked too;
      // without it the mask needs 4+ non-hyphen chars after `sk-` and `ant` is 3, so the
      // raw key body would survive into `SecretHit.excerpt`.
      .replace(
        /\b(github_pat_|gh[pousr]_|xox[abposr]-|sk-|AKIA)([A-Za-z0-9_-]{4,})/g,
        (_m, p1: string, p2: string) => `${p1}${"*".repeat(Math.min(8, p2.length))}`,
      )
      // PEM header: mask the start of the base64 body that the excerpt window pulls in.
      .replace(
        /(PRIVATE KEY-----\s*)([A-Za-z0-9+/=]+)/g,
        (_m, p1: string, p2: string) => `${p1}${"*".repeat(Math.min(8, p2.length))}`,
      )
      .replace(
        /(=\s*['"]?)([^\s'"]{4,})/g,
        (_m, p1: string, p2: string) => `${p1}${"*".repeat(Math.min(8, p2.length))}`,
      )
      .replace(
        /("(?:password|apiKey|api_key|secret|token|auth)"\s*:\s*")([^"]{4,})(")/gi,
        (_m, p1: string, p2: string, p3: string) =>
          `${p1}${"*".repeat(Math.min(8, p2.length))}${p3}`,
      )
  );
}

function excerptAround(text: string, index: number, len: number): string {
  const start = Math.max(0, index - 8);
  const end = Math.min(text.length, index + len + 8);
  return maskSecretExcerpt(text.slice(start, end).replace(/\s+/g, " "));
}

export function scanTextForSecrets(text: string): SecretHit[] {
  if (!text) return [];
  const hits: SecretHit[] = [];
  for (const { id, re, accept } of SECRET_PATTERNS) {
    const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
    const global = new RegExp(re.source, flags);
    let match = global.exec(text);
    while (match) {
      if (!accept || accept(match)) {
        hits.push({
          patternId: id,
          excerpt: excerptAround(text, match.index, match[0].length),
        });
      }
      if (!global.global) break;
      match = global.exec(text);
    }
  }
  return hits;
}

export function secretsAdviseMessage(hits: SecretHit[]): string {
  const ids = [...new Set(hits.map((h) => h.patternId))].join(", ");
  return `Possible secret pattern(s) in prompt (${ids}). Cite: ${CITE}. Remove live credentials before submitting; use env vars or a secrets store.`;
}
