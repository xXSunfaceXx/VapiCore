import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const coreBuildPlatforms = Object.freeze(["linux", "win32", "darwin"]);

export function coreBuildOptions(platform = process.platform, outdir = path.join(root, "dist/core")) {
  if (!coreBuildPlatforms.includes(platform)) throw new Error("Unsupported application build platform.");
  return {
    absWorkingDir: root,
    entryPoints: {
      index: "src/main/application/index.ts",
      "portable-package": "src/main/application/portable-package.ts",
      "update-release-authoring": "src/main/application/update-release-authoring.ts",
      "release-config": "src/main/application/update-release.ts",
      "recipe-qr-utility": "src/main/application/recipe-qr-utility.ts",
      "import-detection-utility": "src/main/application/import-detection-utility.ts",
      "recipe-text-utility": "src/main/application/recipe-text-utility.ts",
      "import-parser-utility": "src/main/import-parser-utility.ts"
    },
    outdir,
    outExtension: { ".js": ".cjs" },
    bundle: true,
    packages: "external",
    platform: "node",
    target: "node22",
    format: "cjs",
    sourcemap: true,
    metafile: true,
    plugins: [
      {
        name: "vapicore-platform-maintenance",
        setup(builder) {
          builder.onResolve({ filter: /^\.\/update-maintenance-platform$/ }, (args) => {
            if (args.importer !== path.join(root, "src/main/application/update-installation-host.ts"))
              throw new Error("Unexpected platform maintenance import.");
            return { path: path.join(root, `src/main/application/update-maintenance.${platform}.ts`) };
          });
        }
      }
    ]
  };
}
