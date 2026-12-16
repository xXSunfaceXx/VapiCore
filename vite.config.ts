import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import path from "node:path";
import { productRendererBoundary } from "./scripts/renderer-build-boundary";

export default defineConfig(({ mode }) => {
  const preview = mode === "preview";
  return {
    root: preview ? "src/renderer/development" : "src/renderer",
    publicDir: path.resolve("src/renderer/public"),
    base: "./",
    plugins: [solid(), ...(!preview ? [productRendererBoundary()] : [])],
    server: { port: 5174, strictPort: true },
    build: {
      outDir: path.resolve(preview ? "dist/preview" : "dist/renderer"),
      emptyOutDir: true,
      manifest: true
    }
  };
});
