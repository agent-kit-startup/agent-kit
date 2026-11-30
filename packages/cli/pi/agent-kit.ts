/**
 * Agent Kit bridge for pi (ADR 2026-11-28_pi-harness-interactive-surface-extension).
 *
 * - Asks the `agent-kit` CLI on PATH where the kit is (`agent-kit paths --json`); this file knows
 *   no kit layout, so a layout change only changes the CLI answer.
 * - Feeds pi the kit's command directory as prompt templates and its skill directories as skills,
 *   read in place: nothing is generated or copied into the repository.
 * - Adds the session-start context from `agent-kit hook session-start --format pi` to the system
 *   prompt as a named `agent-kit` section.
 * - Runs only the `agent-kit` binary on PATH, never repository code (no node_modules/.bin, no dist).
 * - Fail-open: any CLI problem leaves pi running with one warning and no kit context.
 *
 * Runtime imports are node builtins only, so the file loads from the published package as is.
 */
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";

const CLI = "agent-kit";
const PATHS_SCHEMA_VERSION = 1;
const PATHS_TIMEOUT_MS = 10_000;
const CONTEXT_TIMEOUT_MS = 20_000;
const SECTION = "agent-kit";
const TOO_OLD =
  "agent-kit: the CLI on PATH is too old for the pi bridge (no `paths`); update agent-kit.";
/** Survives pi's /reload, which re-creates this module's closure in the same process. */
const TARGET_KEY = Symbol.for("agent-kit.pi-bridge.target");

interface KitPaths {
  schemaVersion: number;
  kitVersion: string;
  root: string;
  commands: string | null;
  skills: string[];
}
interface Kit {
  paths: KitPaths;
  context: string;
}
type Resolution = { kit?: Kit; warning?: string };
type NotifyType = "info" | "warning" | "error";
interface Ctx {
  cwd: string;
  ui: { notify(message: string, type?: NotifyType): void };
}
interface BeforeAgentStartEvent {
  messageType?: "user" | "custom";
  systemPrompt: string;
  systemPromptOptions?: { sections?: Record<string, string> };
}
interface InputEvent {
  text: string;
}
type Handler<E> = (event: E, ctx: Ctx) => unknown;
interface PiApi {
  on(event: "session_start", handler: Handler<unknown>): void;
  on(event: "resources_discover", handler: Handler<unknown>): void;
  on(event: "before_agent_start", handler: Handler<BeforeAgentStartEvent>): void;
  on(event: "input", handler: Handler<InputEvent>): void;
  getCommands(): { name: string; source: string; sourceInfo: { path: string } }[];
  registerCommand(
    name: string,
    options: { description: string; handler: (args: string, ctx: Ctx) => Promise<void> },
  ): void;
}
interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
  missing: boolean;
  timedOut: boolean;
}

function runCli(args: string[], timeout: number, cwd?: string): Promise<CliRun> {
  return new Promise((done) => {
    const child = execFile(
      CLI,
      args,
      { cwd, timeout, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const err = error as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        done({
          code: err ? (typeof err.code === "number" ? err.code : null) : 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          missing: err?.code === "ENOENT",
          timedOut: err?.killed === true,
        });
      },
    );
    child.stdin?.end(); // the hook reads stdin until EOF
  });
}

function why(step: string, run: CliRun, timeout: number): string {
  if (run.missing)
    return `agent-kit: no \`agent-kit\` on PATH; install the Agent Kit CLI to use the pi bridge.`;
  if (run.timedOut) return `agent-kit: \`${step}\` timed out after ${timeout / 1000}s.`;
  if (run.code === 0) return `agent-kit: \`${step}\` printed nothing.`;
  const detail = run.stderr.trim().split("\n")[0] ?? "";
  return `agent-kit: \`${step}\` failed (exit ${run.code ?? "?"})${detail ? `: ${detail}` : ""}.`;
}

function parsePaths(stdout: string): KitPaths | string {
  let value: Partial<KitPaths>;
  try {
    value = JSON.parse(stdout) as Partial<KitPaths>;
  } catch {
    return TOO_OLD;
  }
  if (value.schemaVersion !== PATHS_SCHEMA_VERSION) {
    return `agent-kit: \`agent-kit paths\` answered schemaVersion ${String(value.schemaVersion)}, this bridge reads ${PATHS_SCHEMA_VERSION}; run \`agent-kit pi install\` to update it.`;
  }
  if (typeof value.root !== "string" || !Array.isArray(value.skills)) return TOO_OLD;
  return value as KitPaths;
}

async function resolveKit(dir: string): Promise<Resolution> {
  const run = await runCli(["paths", "--json", "--cwd", dir], PATHS_TIMEOUT_MS);
  // Contract: outside a kit, exit 1 and nothing on stdout. Older CLIs print help for `paths`.
  if (run.code === 1 && run.stdout.trim() === "") return {};
  if (/unknown command/i.test(run.stderr)) return { warning: TOO_OLD };
  if (run.code !== 0) return { warning: why("agent-kit paths", run, PATHS_TIMEOUT_MS) };
  const paths = parsePaths(run.stdout);
  if (typeof paths === "string") return { warning: paths };

  const args = ["hook", "session-start", "--format", "pi", "--cwd", paths.root];
  const hook = await runCli(args, CONTEXT_TIMEOUT_MS, paths.root);
  const header = `Agent Kit root: ${paths.root} (agent-kit ${paths.kitVersion}, pi bridge). Run kit shell commands from this root.`;
  if (hook.code !== 0 || hook.stdout.trim() === "") {
    const warning = `${why("agent-kit hook session-start", hook, CONTEXT_TIMEOUT_MS)} Commands and skills load; no kit context.`;
    return { kit: { paths, context: "" }, warning };
  }
  return { kit: { paths, context: `${header}\n\n${hook.stdout.trim()}` } };
}

function expandHome(input: string): string {
  return input === "~" || input.startsWith("~/") ? homedir() + input.slice(1) : input;
}

type Target = { cwd: string; dir: string };
const store = globalThis as typeof globalThis & { [TARGET_KEY]?: Target };

export default function agentKitBridge(pi: PiApi): void {
  let kit: Kit | undefined;
  /** Arguments typed after a kit command, held from `input` until `before_agent_start`. */
  let pendingArgs: string | undefined;

  const load = async (dir: string, ctx: Ctx): Promise<Resolution> => {
    const result = await resolveKit(dir);
    kit = result.kit;
    if (result.warning) ctx.ui.notify(result.warning, "warning");
    return result;
  };

  pi.on("session_start", async (_event, ctx) => {
    const target = store[TARGET_KEY];
    await load(target && target.cwd === ctx.cwd ? target.dir : ctx.cwd, ctx);
  });

  pi.on("resources_discover", () => {
    if (!kit) return {};
    return {
      promptPaths: kit.paths.commands ? [kit.paths.commands] : [],
      skillPaths: kit.paths.skills,
    };
  });

  // Kit commands use no `$@`, so pi drops what follows `/<command>`. Forward it as an
  // `ARGUMENTS:` message (the Claude Code adapter's convention), for kit commands only.
  pi.on("input", (event) => {
    pendingArgs = undefined;
    const match = /^\/(\S+)\s+(\S[\s\S]*)$/.exec(event.text.trim());
    const commandsDir = kit?.paths.commands;
    if (!match || !commandsDir) return { action: "continue" };
    const fromKit = pi
      .getCommands()
      .some(
        (c) =>
          c.name === match[1] &&
          c.source === "prompt" &&
          c.sourceInfo.path.startsWith(commandsDir + sep),
      );
    if (fromKit) pendingArgs = match[2];
    return { action: "continue" };
  });

  pi.on("before_agent_start", (event) => {
    const args = event.messageType === "custom" ? undefined : pendingArgs;
    pendingArgs = undefined;
    const message = args
      ? { customType: "agent-kit-arguments", content: `ARGUMENTS: ${args}`, display: true }
      : undefined;
    const context = kit?.context ?? "";
    const sections = event.systemPromptOptions?.sections;
    if (sections) {
      if (context) sections[SECTION] = context;
      else delete sections[SECTION];
      return message ? { message } : undefined;
    }
    if (!context) return message ? { message } : undefined;
    return { message, systemPrompt: `${event.systemPrompt}\n\n${context}` };
  });

  pi.registerCommand("agent-kit", {
    description:
      "Point the Agent Kit bridge at a repo (default: current dir) and reload its context; then /reload for its commands",
    handler: async (args, ctx) => {
      const raw = args.trim();
      const dir = raw ? resolve(ctx.cwd, expandHome(raw)) : ctx.cwd;
      const result = await load(dir, ctx);
      if (!result.kit) {
        if (!result.warning)
          ctx.ui.notify(`agent-kit: no Agent Kit at or above ${dir}.`, "warning");
        return;
      }
      store[TARGET_KEY] = { cwd: ctx.cwd, dir };
      ctx.ui.notify(
        `agent-kit: context loaded from ${result.kit.paths.root}. Run /reload to load its slash commands and skills.`,
        "info",
      );
    },
  });
}
