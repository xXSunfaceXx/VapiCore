import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const publicSuite = args[0] === "--public";
const result = spawnSync(
  require("electron"),
  [
    path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs"),
    "run",
    "--config",
    publicSuite ? "scripts/public-tests.mjs" : "vitest.native.config.ts",
    ...(publicSuite ? args.slice(1) : args)
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", CI: "1" }
  }
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
