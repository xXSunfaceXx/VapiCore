import { BrowserWindow, screen, type WebContents } from "electron";
import { createWindowViewport } from "./viewport-host";
import type { ZoomRequest } from "../../shared/application/scale-contract";

const controllers = new WeakMap<BrowserWindow, ReturnType<typeof createWindowViewport>>();
export function attachViewportWindow(window: BrowserWindow) {
  let controller = controllers.get(window);
  if (!controller) {
    controller = createWindowViewport(window, screen);
    controllers.set(window, controller);
  }
  return controller;
}
export function applyViewportZoom(sender: WebContents, request: ZoomRequest) {
  const window = BrowserWindow.fromWebContents(sender);
  if (!window || window.isDestroyed()) throw new Error("Window is unavailable.");
  return attachViewportWindow(window).apply(request);
}
