/**
 * Build step: `pnpm build` in packages/cli runs this after tsup to write
 * `dist/build-stamp.json` (see cli-dist-stamp.ts). Always exits 0.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeCliBuildStamp } from "./cli-dist-stamp.js";

const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const stamp = await writeCliBuildStamp(cliDir);
if (stamp) {
  const source = stamp.sourceCommit
    ? `${stamp.sourceCommit.slice(0, 8)}${stamp.sourceDirty ? " (dirty)" : ""}`
    : "unknown";
  console.error(`build-stamp: dist/build-stamp.json source ${source}`);
} else {
  console.error("build-stamp: could not write dist/build-stamp.json (ignored)");
}
