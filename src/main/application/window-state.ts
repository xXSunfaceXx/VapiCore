import type { BrowserWindow, Rectangle } from "electron";
import { z } from "zod";
import { createStartupCache } from "./startup-cache";
import { boundedWindow } from "./viewport-host";

const dimension = z.number().int().positive().max(65535);
const windowSizeSchema = z
  .object({ version: z.literal(1), width: dimension, height: dimension, maximized: z.boolean() })
  .strict();

type MainWindow = Pick<BrowserWindow, "getNormalBounds" | "isMaximized" | "isDestroyed">;

export function createMainWindowState(directory: string) {
  const cache = createStartupCache(directory, "window-size.json", windowSizeSchema);
  let initial: Pick<Rectangle, "width" | "height"> | undefined;
  return {
    initial(area: Rectangle, setup: boolean) {
      const saved = cache.get();
      const preferred = saved ?? { width: 1280, height: setup ? 1000 : 800 };
      const { width, height } = boundedWindow({ ...area, ...preferred }, area);
      initial = { width, height };
      return { width, height, maximized: saved?.maximized ?? false };
    },
    async save(window: MainWindow) {
      if (!initial || window.isDestroyed()) return;
      const { width, height } = window.getNormalBounds();
      const maximized = window.isMaximized();
      const saved = cache.get();
      // Keep the preferred size when a smaller display constrained the opening bounds.
      const unchanged = width === initial.width && height === initial.height;
      if (unchanged && maximized === (saved?.maximized ?? false)) return;
      await cache.save({
        version: 1,
        width: unchanged && saved ? saved.width : width,
        height: unchanged && saved ? saved.height : height,
        maximized
      });
    }
  };
}
