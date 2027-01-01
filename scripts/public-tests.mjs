import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Only reviewed, cross-platform tests with synthetic input belong in the source archive.
export const unitTests = [
  "src/main/application/recipe-source-validation.test.ts",
  "src/main/import-merge.test.ts",
  "src/main/recipe-import-parsers.test.ts",
  "src/main/recipe-mix-service.test.ts",
  "src/renderer/application/calculator/feedback-cost.test.ts",
  "src/shared/domain/inventory/recipe-mix-stock.test.ts",
  "src/shared/domain/mixing/calculate-mix.golden.test.ts",
  "src/shared/domain/mixing/calculate-mix.property.test.ts",
  "src/shared/domain/mixing/nicotine-only-mode.test.ts",
  "src/shared/domain/mixing/vpg-only-mode.test.ts",
  "src/shared/domain/money/fixed-point.test.ts"
];
export const nativeTests = [
  "src/main/application/backup-roundtrip.native.test.ts",
  "src/main/application/label-template-service.native.test.ts",
  "src/main/application/recipe-remix.native.test.ts",
  "src/main/application/recipe-sources.native.test.ts"
];

export default function publicTestConfig() {
  const native = Boolean(process.versions.electron);
  const include = native ? nativeTests : unitTests;
  for (const name of include) {
    if (!existsSync(name)) throw new Error("Missing public test: " + name);
  }
  return {
    root: fileURLToPath(new URL("../", import.meta.url)),
    test: {
      include,
      environment: "node",
      passWithNoTests: false,
      ...(native && { pool: "forks", fileParallelism: false, testTimeout: 30000, hookTimeout: 30000 })
    }
  };
}
