import type { Plugin } from "vite";

/** Keep development fixtures out of every product chunk, including lazy imports. */
export function productRendererBoundary(): Plugin {
  return {
    name: "vapicore-product-renderer-boundary",
    apply: "build",
    generateBundle() {
      for (const id of this.getModuleIds()) {
        const file = id.split(/[?#]/)[0]!.replaceAll("\\", "/");
        if (file.includes("/node_modules/")) continue;
        if (
          /\/src\/renderer\/(?:App\.tsx|model\.ts|components\/IngredientPanel\.tsx)$/.test(file) ||
          file.includes("/src/renderer/development/") ||
          /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)
        )
          this.error(`Development-only source in product renderer: ${file}`);
      }
    }
  };
}
