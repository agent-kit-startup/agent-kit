import { createRequire } from "node:module";

interface PackageMetadata {
  name?: unknown;
  version?: unknown;
}

const require = createRequire(import.meta.url);

function loadPackageMetadata(): { name: string; version: string } {
  for (const packagePath of ["../package.json", "../../package.json"]) {
    try {
      const metadata = require(packagePath) as PackageMetadata;
      if (typeof metadata.version === "string" && metadata.version.length > 0) {
        const name = typeof metadata.name === "string" ? metadata.name : "";
        return { name, version: metadata.version };
      }
    } catch {
      // Source and bundled builds resolve the package root from different depths.
    }
  }
  throw new Error("Unable to resolve the Agent Kit CLI package version");
}

const PACKAGE_METADATA = loadPackageMetadata();

/** Published package version written into agent-kit.json on install/update. */
export const KIT_VERSION = PACKAGE_METADATA.version;

/** Name of the npm package this CLI was installed from (its own package.json). */
export const KIT_PACKAGE_NAME = PACKAGE_METADATA.name;

/** npm spec of this CLI, used when telling an operator to upgrade the binary. */
export const KIT_PACKAGE_SPEC = "@dadado/agent-kit-cli";

/** Pin a publish to this exact version. Unpinned specs reuse a stale npx/global bin. */
export function pinnedCliSpec(version: string = KIT_VERSION): string {
  return `${KIT_PACKAGE_SPEC}@${version}`;
}
