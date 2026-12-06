import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileExists, writeJson } from "../utils/fs.js";
import { contextConfigPath, intervalElapsed, loadContextConfig } from "./context-config.js";

/** Official Cursor product changelog (detection source SoT). */
export const DEFAULT_CURSOR_CHANGELOG_URL = "https://cursor.com/changelog";

/**
 * In-child changelog fetch timeout. sessionStart spawn timeout must exceed this
 * (see CURSOR_AWARENESS_SPAWN_TIMEOUT_MS in session-start.ts).
 */
export const CHANGELOG_FETCH_TIMEOUT_MS = 15_000;

/** Cursor product majors stay low; CSS/layout tokens on the changelog page are 30–50+. */
export const CURSOR_VERSION_MAJOR_MAX = 20;

const INVENTORY_FILE = "cursor-native-audit.md";
const FEATURES_FILE = "cursor-3-features.md";
const INVENTORY_REL = path.join("docs", INVENTORY_FILE);
const FEATURES_REL = path.join("docs", FEATURES_FILE);

/** Package-relative directory holding the inventory copy (scripts/sync-cli-cursor-audit.mjs). */
export const CURSOR_AUDIT_PACKAGE_DIR = "cursor-audit";

interface InventoryWalk {
  /** Directory that contains docs/cursor-native-audit.md, or null. */
  hit: string | null;
  /** Where prefs and stamps live: the hit, else the git root the walk stopped at, else cwd. */
  configRoot: string;
}

async function walkInventory(cwd: string): Promise<InventoryWalk> {
  const start = path.resolve(cwd);
  let dir = start;
  for (;;) {
    try {
      await access(path.join(dir, INVENTORY_REL));
      return { hit: dir, configRoot: dir };
    } catch {
      // keep walking unless this directory is a git root
    }
    if (await fileExists(path.join(dir, ".git"))) return { hit: null, configRoot: dir };
    const parent = path.dirname(dir);
    if (parent === dir) return { hit: null, configRoot: start };
    dir = parent;
  }
}

/**
 * Walk up from cwd until docs/cursor-native-audit.md exists.
 * Stops at the first directory that contains `.git` (file or directory) if
 * that directory has no inventory, so a nested checkout does not inherit a
 * parent kit inventory. Returns the directory that contains docs/, or null.
 */
export async function resolveInventoryRoot(cwd: string): Promise<string | null> {
  return (await walkInventory(cwd)).hit;
}

/**
 * Directories that may hold the inventory copy shipped inside the CLI package.
 * Published/built: <pkg>/dist/index.js -> <pkg>/cursor-audit/.
 * Dev source: packages/cli/src/lifecycle/*.ts -> packages/cli/cursor-audit/ (sync copy).
 */
export function bundledInventoryDirs(moduleUrl: string = import.meta.url): string[] {
  const here = path.dirname(fileURLToPath(moduleUrl));
  return [
    path.join(here, "..", CURSOR_AUDIT_PACKAGE_DIR),
    path.join(here, "..", "..", CURSOR_AUDIT_PACKAGE_DIR),
  ];
}

async function firstBundledInventoryDir(dirs: string[]): Promise<string | null> {
  for (const dir of dirs) {
    if (await fileExists(path.join(dir, INVENTORY_FILE))) return path.resolve(dir);
  }
  return null;
}

type InventorySource = "repo" | "package";

interface ResolvedInventory {
  source: InventorySource | null;
  /** Directory the inventory is read from (repo root or CLI package copy), or null. */
  root: string | null;
  inventoryRel: string;
  featuresRel: string;
  configRoot: string;
}

async function resolveInventory(cwd: string, bundledDirs: string[]): Promise<ResolvedInventory> {
  const walk = await walkInventory(cwd);
  if (walk.hit) {
    return {
      source: "repo",
      root: walk.hit,
      inventoryRel: INVENTORY_REL,
      featuresRel: FEATURES_REL,
      configRoot: walk.configRoot,
    };
  }
  const bundled = await firstBundledInventoryDir(bundledDirs);
  return {
    source: bundled ? "package" : null,
    root: bundled,
    inventoryRel: bundled ? INVENTORY_FILE : INVENTORY_REL,
    featuresRel: bundled ? FEATURES_FILE : FEATURES_REL,
    configRoot: walk.configRoot,
  };
}

function missingInventoryMessage(): string {
  return `Missing inventory: no ${INVENTORY_REL} in this checkout and no copy bundled with the CLI package. Reinstall or update @dadado/agent-kit-cli, or pass --cwd <path> to a checkout that carries ${INVENTORY_REL}.`;
}

export type CursorAwarenessStatus =
  | "current"
  | "gaps-found"
  | "skipped-disabled"
  | "skipped-interval"
  | "error";

export type CursorAwarenessSeverity = "info" | "advisory" | "stale";

export type CursorAwarenessRoute = "backlog-add" | "dogfood" | "none";

export interface CursorUpdateCheckPrefs {
  enabled: boolean;
  intervalDays: number;
  lastCheckedAt: string | null;
  lastSeenCursorVersion: string | null;
  changelogUrl: string;
}

export interface CursorAwarenessGap {
  id: string;
  severity: CursorAwarenessSeverity;
  path: string;
  evidence: string;
  suggestedRoute: CursorAwarenessRoute;
}

export interface CursorAwarenessResult {
  status: CursorAwarenessStatus;
  /** Always false: check never applies kit or IDE changes. */
  applyRecommended: false;
  /** Always false: never auto Field Reports. */
  fieldReportRecommended: false;
  /**
   * Absolute directory the inventory is read from: the checkout that contains
   * docs/ (`inventorySource: "repo"`) or the CLI package copy
   * (`inventorySource: "package"`); null when neither exists.
   */
  inventoryRoot: string | null;
  /** Where the inventory came from; null when missing. */
  inventorySource: InventorySource | null;
  /** Absolute directory whose .cursor/context/config.json holds prefs and stamps. */
  configRoot: string;
  /** Inventory path relative to inventoryRoot. */
  inventoryPath: string;
  /** Feature map path relative to inventoryRoot. */
  featuresPath: string;
  changelogUrl: string | null;
  latestCursorVersion: string | null;
  lastSeenCursorVersion: string | null;
  inventoryRefreshed: string | null;
  openActionIds: string[];
  gaps: CursorAwarenessGap[];
  message: string;
  conveyorHint: string;
}

export interface CursorAwarenessOptions {
  /** When true, honor cursorUpdateCheck.enabled + intervalDays. */
  respectPrefs?: boolean;
  /** Persist lastCheckedAt / lastSeenCursorVersion after a successful network or inventory check. */
  stamp?: boolean;
  /** Skip network changelog fetch; inventory-only advisory. */
  offline?: boolean;
  /** Override changelog URL (HTTPS). */
  changelogUrl?: string;
  /** Injected changelog body (tests). */
  changelogBody?: string;
  /** Injected fetch implementation (tests). */
  fetchText?: (url: string) => Promise<string>;
  /** Override the CLI package inventory directories (tests). */
  bundledInventoryDirs?: string[];
}

const DEFAULT_PREFS: CursorUpdateCheckPrefs = {
  enabled: false,
  intervalDays: 7,
  lastCheckedAt: null,
  lastSeenCursorVersion: null,
  changelogUrl: DEFAULT_CURSOR_CHANGELOG_URL,
};

const CONVEYOR_HINT =
  "Confirmed gaps: Ask HITL then `/backlog-add` or `/dogfood` (lane-aware). Never auto Field Reports. Native-audit version prose owned by parked Marketplace plan.";

export function readCursorUpdateCheckPrefs(config: unknown): CursorUpdateCheckPrefs {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return { ...DEFAULT_PREFS };
  }
  const raw = (config as Record<string, unknown>).cursorUpdateCheck;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_PREFS };
  }
  const uc = raw as Record<string, unknown>;
  const intervalDays =
    typeof uc.intervalDays === "number" && Number.isInteger(uc.intervalDays) && uc.intervalDays >= 1
      ? uc.intervalDays
      : DEFAULT_PREFS.intervalDays;
  const changelogUrl =
    typeof uc.changelogUrl === "string" && uc.changelogUrl.startsWith("https://")
      ? uc.changelogUrl
      : DEFAULT_PREFS.changelogUrl;
  return {
    enabled: uc.enabled === true,
    intervalDays,
    lastCheckedAt: typeof uc.lastCheckedAt === "string" ? uc.lastCheckedAt : null,
    lastSeenCursorVersion:
      typeof uc.lastSeenCursorVersion === "string" ? uc.lastSeenCursorVersion : null,
    changelogUrl,
  };
}

/** Persist cursorUpdateCheck prefs; refuses implausible lastSeenCursorVersion values. */
export async function stampCursorUpdateCheck(
  cwd: string,
  patch: { lastSeenCursorVersion?: string | null },
): Promise<void> {
  const existing = (await loadContextConfig(cwd)) ?? {};
  const prev =
    existing.cursorUpdateCheck && typeof existing.cursorUpdateCheck === "object"
      ? { ...(existing.cursorUpdateCheck as Record<string, unknown>) }
      : {};
  const nextSeen =
    patch.lastSeenCursorVersion !== undefined ? patch.lastSeenCursorVersion : undefined;
  // Refuse to persist implausible versions (e.g. CSS 49.511) as the baseline.
  if (nextSeen !== undefined && nextSeen !== null && !isPlausibleCursorVersion(nextSeen)) {
    existing.cursorUpdateCheck = {
      ...DEFAULT_PREFS,
      ...prev,
      lastCheckedAt: new Date().toISOString(),
    };
    await writeJson(contextConfigPath(cwd), existing);
    return;
  }
  existing.cursorUpdateCheck = {
    ...DEFAULT_PREFS,
    ...prev,
    lastCheckedAt: new Date().toISOString(),
    ...(nextSeen !== undefined ? { lastSeenCursorVersion: nextSeen } : {}),
  };
  await writeJson(contextConfigPath(cwd), existing);
}

/** True when major is in the plausible Cursor product range (rejects CSS/layout noise). */
export function isPlausibleCursorVersion(version: string): boolean {
  const parts = String(version).split(".");
  if (parts.length < 2 || parts.length > 3) return false;
  const major = Number(parts[0]);
  const minor = Number(parts[1]);
  const patch = parts.length === 3 ? Number(parts[2]) : 0;
  if ([major, minor, patch].some((n) => Number.isNaN(n) || n < 0)) return false;
  if (major >= 2000 || major > CURSOR_VERSION_MAJOR_MAX) return false;
  if (minor > 999 || patch > 999) return false;
  return true;
}

/** Extract highest plausible Cursor product version from changelog HTML/text. */
export function extractLatestCursorVersion(changelogText: string): string | null {
  const text = String(changelogText ?? "");
  const candidates: string[] = [];

  const push = (major: string, minor: string, patch?: string) => {
    const version = patch !== undefined ? `${major}.${minor}.${patch}` : `${major}.${minor}`;
    if (isPlausibleCursorVersion(version)) candidates.push(version);
  };

  // Prefer cursor.com/changelog release labels: <span class="label">3.11</span>
  for (const m of text.matchAll(/<span class="label">(\d+)\.(\d+)(?:\.(\d+))?<\/span>/gi)) {
    push(m[1] ?? "", m[2] ?? "", m[3]);
  }

  // Plain-text / markdown changelog lines: "3.6 May 29 · Changelog"
  for (const m of text.matchAll(
    /\b(\d+)\.(\d+)(?:\.(\d+))?\b(?=[^\n]{0,48}(?:Changelog|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))/gi,
  )) {
    push(m[1] ?? "", m[2] ?? "", m[3]);
  }

  // Fallback: any plausible token (never CSS/layout majors like 49.511).
  if (candidates.length === 0) {
    for (const m of text.matchAll(/\b(\d+)\.(\d+)(?:\.(\d+))?\b/g)) {
      push(m[1] ?? "", m[2] ?? "", m[3]);
    }
  }

  let best: string | null = null;
  let bestScore = -1;
  for (const version of candidates) {
    const parts = version.split(".").map(Number);
    const score = (parts[0] ?? 0) * 1_000_000 + (parts[1] ?? 0) * 1_000 + (parts[2] ?? 0);
    if (score > bestScore) {
      bestScore = score;
      best = version;
    }
  }
  return best;
}

/** Compare loose Cursor product versions (X.Y or X.Y.Z). Returns -1 / 0 / 1. */
export function compareCursorVersion(a: string, b: string): number {
  const pa = a.split(".").map((p) => Number(p));
  const pb = b.split(".").map((p) => Number(p));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (Number.isNaN(da) || Number.isNaN(db)) return 0;
    if (da !== db) return da < db ? -1 : 1;
  }
  return 0;
}

/** Parse `last refreshed **YYYY-MM-DD**` from the inventory intro. */
export function parseInventoryRefreshed(markdown: string): string | null {
  const m = markdown.match(/last refreshed\s+\*\*(\d{4}-\d{2}-\d{2})\*\*/i);
  return m?.[1] ?? null;
}

/** Open action-item IDs from the Action items table (`| ID | Open |`). */
export function parseOpenActionIds(markdown: string): string[] {
  const ids: string[] = [];
  for (const line of markdown.split("\n")) {
    const m = line.match(/^\|\s*([A-Z]\d+)\s*\|\s*Open\s*\|/i);
    if (m?.[1]) ids.push(m[1]);
  }
  return ids;
}

/** Feature names from the cursor-3-features table (first column). */
export function parseFeatureMapNames(markdown: string): string[] {
  const names: string[] = [];
  let inTable = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("| Feature |")) {
      inTable = true;
      continue;
    }
    if (inTable) {
      if (!line.startsWith("|")) break;
      if (line.includes("---")) continue;
      const cells = line.split("|").map((c) => c.trim());
      const name = cells[1];
      if (name && name.toLowerCase() !== "feature") names.push(name);
    }
  }
  return names;
}

const HEADING_NOISE = new Set([
  "changelog",
  "improvements",
  "bug fixes",
  "get started",
  "settings",
  "powered by",
  "powered by cloud agents",
  "shared context",
  "desktop improvements",
  "desktop bug fixes",
  "agents window improvements",
  "agents window bug fixes",
  "what's new in cursor",
  "latest updates",
  "release notes",
]);

const MAX_FEATURE_KEYWORD_GAPS = 12;

function visibleTextFromHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#?\w+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeFeatureKeyword(raw: string): string | null {
  let value = raw
    .replace(/^#+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  value = value.replace(/[.,:;]+$/g, "");
  value = value.replace(/\s+(improvements|bug fixes)$/i, "").trim();
  if (!value) return null;
  if (value.startsWith("/")) {
    const cmd = value.match(/^\/[a-z][a-z0-9-]{1,32}$/i);
    return cmd?.[0] ? cmd[0].toLowerCase() : null;
  }
  const lower = value.toLowerCase();
  if (HEADING_NOISE.has(lower)) return null;
  if (/^\d+(\.\d+){1,2}$/.test(value)) return null;
  if (value.length < 4 || value.length > 80) return null;
  return value;
}

export function slugifyFeatureKeyword(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Named changelog surfaces (headings and slash commands), not CSS/layout tokens. */
export function extractChangelogFeatureKeywords(changelogText: string): string[] {
  const text = String(changelogText ?? "");
  const buckets: { slash: string[]; h1: string[]; h2: string[]; h3: string[] } = {
    slash: [],
    h1: [],
    h2: [],
    h3: [],
  };
  const seen = new Set<string>();
  const push = (raw: string, bucket: keyof typeof buckets) => {
    const keyword = normalizeFeatureKeyword(raw);
    if (!keyword) return;
    const key = keyword.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    buckets[bucket].push(keyword);
  };

  for (const match of text.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)) {
    push(visibleTextFromHtml(match[1] ?? ""), "h1");
  }
  for (const match of text.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)) {
    push(visibleTextFromHtml(match[1] ?? ""), "h2");
  }
  for (const match of text.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)) {
    push(visibleTextFromHtml(match[1] ?? ""), "h3");
  }
  for (const match of text.matchAll(/^#\s+(.+)$/gm)) {
    push(match[1] ?? "", "h1");
  }
  for (const match of text.matchAll(/^##\s+(.+)$/gm)) {
    push(match[1] ?? "", "h2");
  }
  for (const match of text.matchAll(/^###\s+(.+)$/gm)) {
    push(match[1] ?? "", "h3");
  }
  for (const match of text.matchAll(/(^|[\s>`(])(\/[a-z][a-z0-9-]{1,32})(?![/\w-])/gi)) {
    push(match[2] ?? "", "slash");
  }
  return [...buckets.slash, ...buckets.h1, ...buckets.h2, ...buckets.h3];
}

/** Keywords the changelog names that neither inventory file mentions. */
export function findMissingInventoryKeywords(keywords: string[], haystack: string): string[] {
  const lower = String(haystack ?? "").toLowerCase();
  return keywords.filter((keyword) => {
    const needle = keyword.toLowerCase();
    if (lower.includes(needle)) return false;
    if (needle.startsWith("/") && lower.includes(needle.slice(1))) return false;
    return true;
  });
}

async function defaultFetchText(url: string): Promise<string> {
  if (!url.startsWith("https://")) {
    throw new Error(`Refusing non-HTTPS changelog URL: ${url}`);
  }
  const res = await fetch(url, {
    headers: { Accept: "text/html,text/plain;q=0.9,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(CHANGELOG_FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Changelog fetch failed: HTTP ${res.status}`);
  }
  return res.text();
}

function baseResult(
  partial: Omit<
    CursorAwarenessResult,
    "applyRecommended" | "fieldReportRecommended" | "conveyorHint"
  >,
): CursorAwarenessResult {
  return {
    ...partial,
    applyRecommended: false,
    fieldReportRecommended: false,
    conveyorHint: CONVEYOR_HINT,
  };
}

/**
 * Advisory Cursor product-update awareness check.
 * Diffs changelog / inventory signals; never applies; never recommends Field Reports.
 */
export async function checkCursorUpdateAwareness(
  cwd: string,
  options: CursorAwarenessOptions = {},
): Promise<CursorAwarenessResult> {
  const resolved = await resolveInventory(
    cwd,
    options.bundledInventoryDirs ?? bundledInventoryDirs(),
  );
  const { configRoot } = resolved;
  const inventoryRoot = resolved.root;
  const inventorySource = resolved.source;
  const inventoryRel = resolved.inventoryRel;
  const featuresRel = resolved.featuresRel;
  const prefs = readCursorUpdateCheckPrefs(await loadContextConfig(configRoot));
  const changelogUrl = options.changelogUrl ?? prefs.changelogUrl;

  if (options.respectPrefs) {
    if (!prefs.enabled) {
      return baseResult({
        status: "skipped-disabled",
        inventoryRoot,
        inventorySource,
        configRoot,
        inventoryPath: inventoryRel,
        featuresPath: featuresRel,
        changelogUrl,
        latestCursorVersion: null,
        lastSeenCursorVersion: prefs.lastSeenCursorVersion,
        inventoryRefreshed: null,
        openActionIds: [],
        gaps: [],
        message:
          "cursorUpdateCheck.enabled is false (opt-in). Set true in .cursor/context/config.json to nudge.",
      });
    }
    if (!intervalElapsed(prefs.lastCheckedAt, prefs.intervalDays)) {
      return baseResult({
        status: "skipped-interval",
        inventoryRoot,
        inventorySource,
        configRoot,
        inventoryPath: inventoryRel,
        featuresPath: featuresRel,
        changelogUrl,
        latestCursorVersion: null,
        lastSeenCursorVersion: prefs.lastSeenCursorVersion,
        inventoryRefreshed: null,
        openActionIds: [],
        gaps: [],
        message: `Within cursorUpdateCheck.intervalDays (${prefs.intervalDays}); last check ${prefs.lastCheckedAt}.`,
      });
    }
  }

  if (!inventoryRoot) {
    return baseResult({
      status: "error",
      inventoryRoot: null,
      inventorySource: null,
      configRoot,
      inventoryPath: inventoryRel,
      featuresPath: featuresRel,
      changelogUrl,
      latestCursorVersion: null,
      lastSeenCursorVersion: prefs.lastSeenCursorVersion,
      inventoryRefreshed: null,
      openActionIds: [],
      gaps: [],
      message: missingInventoryMessage(),
    });
  }

  const inventoryPath = path.join(inventoryRoot, inventoryRel);
  const featuresPath = path.join(inventoryRoot, featuresRel);

  let inventoryMd: string;
  try {
    inventoryMd = await readFile(inventoryPath, "utf8");
  } catch {
    return baseResult({
      status: "error",
      inventoryRoot,
      inventorySource,
      configRoot,
      inventoryPath: inventoryRel,
      featuresPath: featuresRel,
      changelogUrl,
      latestCursorVersion: null,
      lastSeenCursorVersion: prefs.lastSeenCursorVersion,
      inventoryRefreshed: null,
      openActionIds: [],
      gaps: [],
      message: missingInventoryMessage(),
    });
  }

  const inventoryRefreshed = parseInventoryRefreshed(inventoryMd);
  const openActionIds = parseOpenActionIds(inventoryMd);
  const gaps: CursorAwarenessGap[] = [];
  let featuresMd = "";

  // The packaged copy is the kit's own inventory: its Open actions are kit-owned
  // work, so a consumer sees them as info, not as something to enqueue.
  const kitOwned = inventorySource === "package";
  for (const id of openActionIds) {
    gaps.push({
      id: `open-action-${id}`,
      severity: kitOwned ? "info" : "advisory",
      path: inventoryRel,
      evidence: kitOwned
        ? `Action item ${id} is Open in the Agent Kit native-audit inventory (kit-owned)`
        : `Action item ${id} is Open in the native-audit inventory`,
      suggestedRoute: kitOwned ? "none" : "backlog-add",
    });
  }

  if (inventoryRefreshed) {
    const refreshedMs = Date.parse(inventoryRefreshed);
    if (!Number.isNaN(refreshedMs)) {
      const ageDays = (Date.now() - refreshedMs) / (24 * 60 * 60 * 1000);
      if (ageDays > 45) {
        gaps.push({
          id: "inventory-stale",
          severity: "stale",
          path: inventoryRel,
          evidence: `Inventory last refreshed ${inventoryRefreshed} (>45 days). Version-prose refresh owned by parked Marketplace plan; awareness reports only.`,
          suggestedRoute: "none",
        });
      }
    }
  }

  try {
    featuresMd = await readFile(featuresPath, "utf8");
    if (parseFeatureMapNames(featuresMd).length === 0) {
      gaps.push({
        id: "features-map-empty",
        severity: "info",
        path: featuresRel,
        evidence: "Secondary feature map has no Feature table rows",
        suggestedRoute: "none",
      });
    }
  } catch {
    gaps.push({
      id: "features-map-missing",
      severity: "info",
      path: featuresRel,
      evidence: "Secondary feature map missing; changelog/inventory check continues",
      suggestedRoute: "none",
    });
  }

  let latestCursorVersion: string | null = null;
  if (!options.offline) {
    try {
      const body =
        options.changelogBody ?? (await (options.fetchText ?? defaultFetchText)(changelogUrl));
      latestCursorVersion = extractLatestCursorVersion(body);
      const haystack = `${inventoryMd}\n${featuresMd}`;
      const missingKeywords = findMissingInventoryKeywords(
        extractChangelogFeatureKeywords(body),
        haystack,
      );
      for (const keyword of missingKeywords.slice(0, MAX_FEATURE_KEYWORD_GAPS)) {
        const slug = slugifyFeatureKeyword(keyword);
        if (!slug) continue;
        gaps.push({
          id: `feature-keyword-miss:${slug}`,
          severity: "advisory",
          path: featuresRel,
          evidence: `Changelog names "${keyword}" which is not listed in native-audit or cursor-3-features`,
          suggestedRoute: "backlog-add",
        });
      }
      if (
        latestCursorVersion &&
        prefs.lastSeenCursorVersion &&
        compareCursorVersion(latestCursorVersion, prefs.lastSeenCursorVersion) > 0
      ) {
        gaps.push({
          id: "changelog-ahead",
          severity: "advisory",
          path: changelogUrl,
          evidence: `Changelog latest ${latestCursorVersion} is ahead of lastSeenCursorVersion ${prefs.lastSeenCursorVersion}`,
          suggestedRoute: "backlog-add",
        });
      } else if (latestCursorVersion && !prefs.lastSeenCursorVersion) {
        gaps.push({
          id: "changelog-baseline",
          severity: "info",
          path: changelogUrl,
          evidence: `Changelog latest ${latestCursorVersion}; no lastSeenCursorVersion baseline yet (stamp to baseline)`,
          suggestedRoute: "none",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return baseResult({
        status: "error",
        inventoryRoot,
        inventorySource,
        configRoot,
        inventoryPath: inventoryRel,
        featuresPath: featuresRel,
        changelogUrl,
        latestCursorVersion: null,
        lastSeenCursorVersion: prefs.lastSeenCursorVersion,
        inventoryRefreshed,
        openActionIds,
        gaps,
        message: `Changelog fetch error: ${msg}`,
      });
    }
  }

  if (options.stamp) {
    await stampCursorUpdateCheck(configRoot, {
      lastSeenCursorVersion: latestCursorVersion ?? prefs.lastSeenCursorVersion,
    });
  }

  const status: CursorAwarenessStatus = gaps.length > 0 ? "gaps-found" : "current";
  const message =
    status === "current"
      ? "No advisory Cursor-update gaps vs inventory (check-only)."
      : `Found ${gaps.length} advisory gap(s). ${CONVEYOR_HINT}`;

  return baseResult({
    status,
    inventoryRoot,
    inventorySource,
    configRoot,
    inventoryPath: inventoryRel,
    featuresPath: featuresRel,
    changelogUrl: options.offline ? null : changelogUrl,
    latestCursorVersion,
    lastSeenCursorVersion: prefs.lastSeenCursorVersion,
    inventoryRefreshed,
    openActionIds,
    gaps,
    message,
  });
}
