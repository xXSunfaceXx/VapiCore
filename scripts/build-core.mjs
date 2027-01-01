import fs from "node:fs/promises";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { buildWindowsHelper } from "./build-windows-helper.mjs";
import { buildLinuxPrintHelper } from "./build-linux-helper.mjs";
import { coreBuildOptions } from "./core-build-config.mjs";
import { buildMacHelper } from "./build-macos-helper.mjs";
import { buildDatabaseFido } from "./build-database-fido.mjs";

buildDatabaseFido();

if (process.platform === "linux") buildLinuxPrintHelper();
if (process.platform === "win32")
  buildWindowsHelper(fileURLToPath(new URL("../dist/helper/vapicore-update-helper.exe", import.meta.url)));
if (process.platform === "darwin") {
  const archive = fileURLToPath(
    new URL("../node_modules/.cache/vapicore/Sparkle-2.10.1.tar.xz", import.meta.url)
  );
  try {
    await fs.access(archive);
  } catch {
    throw new Error(
      "Missing Sparkle-2.10.1.tar.xz in node_modules/.cache/vapicore. For a local DMG, follow the macOS steps in BUILDING.md."
    );
  }
  buildMacHelper(fileURLToPath(new URL("../", import.meta.url)), archive);
}

const core = await build(coreBuildOptions());
await fs.writeFile(
  new URL("../dist/core/build-platform.json", import.meta.url),
  JSON.stringify({ schemaVersion: 1, platform: process.platform, arch: process.arch }) + "\n"
);
await fs.writeFile(
  new URL("../dist/core/build-inputs.json", import.meta.url),
  JSON.stringify(core.metafile, null, 2) + "\n"
);

await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["src/preload/profile.ts", "src/preload/viewport.ts"],
  outdir: "dist/preload",
  outExtension: { ".js": ".cjs" },
  bundle: true,
  external: ["electron"],
  platform: "browser",
  target: "es2023",
  format: "cjs"
});

await fs.copyFile(
  new URL("../resources/atf-catalog-seed.ndjson", import.meta.url),
  new URL("../dist/core/atf-catalog-seed.ndjson", import.meta.url)
);
