import path from "node:path";
import { defineCommand } from "citty";
import type { AgentBackend } from "../plan-loop/backends.js";
import { getBackend } from "../plan-loop/backends.js";
import { detectAgentBackend, listDetectBackendIds } from "../plan-loop/detect.js";
import { DRIVER_EVENTS_FORMATS } from "../plan-loop/driver-events.js";
import { LAND_ON_GATE_DESCRIPTION } from "../plan-loop/gate-exit.js";
import { HITL_UNANSWERED_EXIT_CODE } from "../plan-loop/hitl-relay.js";
import { parseLocalModelId } from "../plan-loop/local.js";
import { loadRolesContext, resolveWorkerRole } from "../plan-loop/model-roles.js";
import { runPlanLoop } from "../plan-loop/run-loop.js";
import { logger } from "../utils/logger.js";
import { negatedFlag } from "./negated-flag.js";

export const runPlanCommand = defineCommand({
  meta: {
    name: "run-plan",
    description: "Headless continuous plan runner (one fresh agent per tick). Never git-prod.",
  },
  args: {
    cwd: {
      type: "string",
      description: "Project root (default: current directory)",
      default: process.cwd(),
    },
    "max-ticks": {
      type: "string",
      description: "Maximum ticks before stopping (default: 10)",
      default: "10",
    },
    model: {
      type: "string",
      description:
        "Optional model id passed to the agent backend (default: plan worker_model, then config roles.worker.model)",
      default: "",
    },
    sleep: {
      type: "string",
      description: "Seconds to sleep between ticks (default: 5)",
      default: "5",
    },
    backend: {
      type: "string",
      description: `Agent backend (${listDetectBackendIds().join(" | ")}; default: plan worker_backend, then config roles.worker.backend, then cursor-agent)`,
      default: "",
    },
    "dry-run": {
      type: "boolean",
      description: "Print the tick prompt and exit without starting an agent",
      default: false,
    },
    "no-hitl": {
      type: "boolean",
      description: `CI: never prompt; a HITL gate stops the run with exit ${HITL_UNANSWERED_EXIT_CODE} (no default answer)`,
      default: false,
    },
    "on-limit": {
      type: "string",
      description:
        "Backend for the next fresh tick when a tick stops on a vendor usage limit (once per run; default: stop)",
      default: "",
    },
    events: {
      type: "string",
      description:
        "Driver mode for apps: `ndjson` writes only NDJSON events to stdout and reads HITL answers as JSON lines on stdin (no TTY needed; see docs/driver-events-protocol.md)",
      default: "",
    },
    "land-on-gate": {
      type: "boolean",
      description: LAND_ON_GATE_DESCRIPTION,
      default: false,
    },
    plain: {
      type: "boolean",
      description:
        "Status lines instead of the Mission Control live view (the default on a TTY; non-TTY, NO_COLOR and CI are always plain)",
      default: false,
    },
  },
  async run({ args }) {
    const maxTicks = Number.parseInt(String(args["max-ticks"]), 10);
    const sleepSeconds = Number.parseFloat(String(args.sleep));
    if (!Number.isFinite(maxTicks) || maxTicks < 1) {
      logger.error("--max-ticks must be a positive integer");
      process.exitCode = 1;
      return;
    }
    if (!Number.isFinite(sleepSeconds) || sleepSeconds < 0) {
      logger.error("--sleep must be a non-negative number");
      process.exitCode = 1;
      return;
    }

    const events = String(args.events ?? "");
    if (events && !(DRIVER_EVENTS_FORMATS as readonly string[]).includes(events)) {
      logger.error(`--events must be one of: ${DRIVER_EVENTS_FORMATS.join(", ")}`);
      process.exitCode = 1;
      return;
    }

    // CLI flag > plan frontmatter > config roles.worker > cursor-agent
    // (ADR 2026-11-16 model roles). A malformed roles value stops here.
    const root = path.resolve(args.cwd);
    const rolesCtx = await loadRolesContext(root, true);
    if (!rolesCtx.ok) {
      logger.error(rolesCtx.error);
      process.exitCode = 1;
      return;
    }
    const worker = resolveWorkerRole({
      flagBackend: String(args.backend ?? ""),
      flagModel: String(args.model ?? ""),
      plan: rolesCtx.plan,
      roles: rolesCtx.roles,
      defaultBackend: "cursor-agent",
    });
    // Driver mode owns stdout (NDJSON only): roles notes go to stderr there.
    for (const warning of worker.warnings) {
      if (events) process.stderr.write(`roles: ${warning}\n`);
      else logger.warn(`roles: ${warning}`);
    }

    let backend: AgentBackend;
    try {
      const requested = worker.backend;
      if (requested === "auto") {
        const detected = await detectAgentBackend("auto");
        if (!detected.ok) {
          logger.error(detected.message);
          process.exitCode = 1;
          return;
        }
        backend = getBackend(detected.id);
      } else {
        backend = getBackend(requested);
      }
    } catch (err) {
      logger.error(String(err));
      process.exitCode = 1;
      return;
    }

    let onLimit: AgentBackend | undefined;
    const onLimitId = String(args["on-limit"] ?? "").trim();
    if (backend.id === "local") {
      // ADR 2026-11-28 local backend point 2: explicit-only, no fallback, and
      // `--on-limit` never moves a local run to another (paid) engine.
      const problem = localRunProblem(worker.model, onLimitId);
      if (problem) {
        logger.error(problem);
        process.exitCode = 1;
        return;
      }
    }
    if (onLimitId) {
      try {
        onLimit = getBackend(onLimitId);
      } catch (err) {
        logger.error(`--on-limit: ${String(err)}`);
        process.exitCode = 1;
        return;
      }
    }

    const code = await runPlanLoop({
      root,
      maxTicks,
      sleepSeconds,
      model: worker.model,
      roles: {
        roles: rolesCtx.roles,
        backendSource: worker.backendSource,
        ...(worker.modelSource ? { modelSource: worker.modelSource } : {}),
        reviewer: rolesCtx.reviewer,
      },
      dryRun: Boolean(args["dry-run"]),
      backend,
      noHitl: negatedFlag(args, "hitl"),
      plain: Boolean(args.plain),
      landOnGate: Boolean(args["land-on-gate"]),
      ...(events ? { events: {} } : {}),
      ...(onLimit ? { onLimit } : {}),
    });
    process.exitCode = code;
  },
});

/** Setup errors for `--backend local` caught before the loop starts (null = ok). */
export function localRunProblem(model: string | undefined, onLimitId: string): string | null {
  if (onLimitId) {
    return "--on-limit is not available with --backend local: a local run never moves to another engine (it would spend an account and send the repository to a vendor).";
  }
  const parsed = parseLocalModelId(model);
  return parsed.ok ? null : parsed.message;
}
