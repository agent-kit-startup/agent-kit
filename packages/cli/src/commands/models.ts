import { defineCommand } from "citty";
import {
  type DiscoverLocalModelsDeps,
  discoverLocalModels,
  renderLocalModels,
} from "../plan-loop/local-models.js";

export interface ModelsCommandResult {
  exitCode: number;
  stdout: string;
}

/**
 * Body of `agent-kit models`, returned instead of printed so it is testable. Always exit 0: a
 * source that does not answer is a note in the report, never an error.
 */
export async function runModelsCommand(
  json: boolean,
  deps: DiscoverLocalModelsDeps = {},
): Promise<ModelsCommandResult> {
  const report = await discoverLocalModels(deps);
  return {
    exitCode: 0,
    stdout: json ? JSON.stringify(report, null, 2) : renderLocalModels(report),
  };
}

/**
 * Read-only list of local text models (Omarchy, Ollama, LM Studio, llama.cpp server) for the
 * `local` backend and Colony's engine picker. `--json` is the versioned contract (`schemaVersion`).
 */
export const modelsCommand = defineCommand({
  meta: {
    name: "models",
    description:
      "List local text models (Omarchy, Ollama, LM Studio, llama.cpp; read-only, loopback only; --json)",
  },
  args: {
    json: {
      type: "boolean",
      default: false,
      description: "Print { schemaVersion, models, sources, pi } as JSON",
    },
  },
  async run({ args }) {
    const result = await runModelsCommand(args.json === true);
    process.stdout.write(`${result.stdout}\n`);
    process.exitCode = result.exitCode;
  },
});
