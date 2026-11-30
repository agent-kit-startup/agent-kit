import { defineCommand } from "citty";
import {
  type KitSurfacePaths,
  noKitRootMessage,
  renderKitSurfacePaths,
  resolveKitSurfacePaths,
} from "../lifecycle/kit-surface-paths.js";

export interface PathsCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Body of `agent-kit paths`, with the output returned instead of printed so it is testable.
 * Outside a kit: exit 1, the reason on stderr, nothing on stdout (no JSON either).
 */
export async function runPathsCommand(cwd: string, json: boolean): Promise<PathsCommandResult> {
  const paths: KitSurfacePaths | null = await resolveKitSurfacePaths(cwd);
  if (!paths) return { exitCode: 1, stdout: "", stderr: noKitRootMessage(cwd) };
  return {
    exitCode: 0,
    stdout: json ? JSON.stringify(paths, null, 2) : renderKitSurfacePaths(paths),
    stderr: "",
  };
}

/**
 * Read-only kit locator for host adapters (the pi extension): kit root, command directory and
 * skill directories as absolute paths. `--json` is the versioned contract (`schemaVersion`).
 */
export const pathsCommand = defineCommand({
  meta: {
    name: "paths",
    description: "Print the kit root and its command and skill directories (read-only; --json)",
  },
  args: {
    cwd: {
      type: "string",
      default: process.cwd(),
      description: "Directory to resolve the kit root from (walks up to the git root)",
    },
    json: {
      type: "boolean",
      default: false,
      description: "Print { schemaVersion, kitVersion, root, commands, skills } as JSON",
    },
  },
  async run({ args }) {
    const cwd = typeof args.cwd === "string" ? args.cwd : process.cwd();
    const result = await runPathsCommand(cwd, args.json === true);
    if (result.stdout) process.stdout.write(`${result.stdout}\n`);
    if (result.stderr) process.stderr.write(`${result.stderr}\n`);
    process.exitCode = result.exitCode;
  },
});
