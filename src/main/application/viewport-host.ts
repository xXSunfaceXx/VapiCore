import type { BrowserWindow, Screen, Input, Event as ElectronEvent, Rectangle } from "electron";
import {
  zoomCommandChannel,
  zoomRequestSchema,
  type ZoomCommand,
  type ZoomRequest
} from "../../shared/application/scale-contract";

type ViewWindow = Pick<
  BrowserWindow,
  | "isDestroyed"
  | "isMaximized"
  | "isFullScreen"
  | "getBounds"
  | "setBounds"
  | "getContentSize"
  | "setMinimumSize"
  | "on"
  | "off"
  | "once"
> & {
  webContents: Pick<
    BrowserWindow["webContents"],
    "getZoomFactor" | "setZoomFactor" | "send" | "on" | "off" | "isDestroyed"
  >;
};
type Displays = Pick<Screen, "getDisplayMatching" | "on" | "off">;
const displayObservers = new WeakMap<Displays, { listeners: Set<() => void>; notify: () => void }>();
function observeDisplays(displays: Displays, listener: () => void) {
  let observer = displayObservers.get(displays);
  if (!observer) {
    const listeners = new Set<() => void>();
    observer = { listeners, notify: () => listeners.forEach((changed) => changed()) };
    displayObservers.set(displays, observer);
    displays.on("display-metrics-changed", observer.notify);
    displays.on("display-removed", observer.notify);
  }
  observer.listeners.add(listener);
  return () => {
    observer.listeners.delete(listener);
    if (observer.listeners.size) return;
    displays.off("display-metrics-changed", observer.notify);
    displays.off("display-removed", observer.notify);
    displayObservers.delete(displays);
  };
}
const sameBounds = (first: Rectangle, second: Rectangle) =>
  first.x === second.x &&
  first.y === second.y &&
  first.width === second.width &&
  first.height === second.height;

export function boundedWindow(bounds: Rectangle, area: Rectangle): Rectangle {
  const width = Math.round(Math.min(area.width, Math.max(Math.min(320, area.width), bounds.width)));
  const height = Math.round(Math.min(area.height, Math.max(Math.min(240, area.height), bounds.height)));
  return {
    width,
    height,
    x: Math.round(Math.min(area.x + area.width - width, Math.max(area.x, bounds.x))),
    y: Math.round(Math.min(area.y + area.height - height, Math.max(area.y, bounds.y)))
  };
}

export function createWindowViewport(window: ViewWindow, displays: Displays, platform = process.platform) {
  const contents = window.webContents;
  let disposed = false;
  let display = "";
  let base: { width: number; height: number; applied: Rectangle } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => !disposed && !window.isDestroyed() && !contents.isDestroyed();
  const area = () => displays.getDisplayMatching(window.getBounds()).workArea;
  const limits = (workArea: Rectangle) =>
    window.setMinimumSize(Math.min(320, workArea.width), Math.min(240, workArea.height));
  const fit = (force: boolean) => {
    if (!alive()) return;
    const workArea = area();
    const signature = JSON.stringify(workArea);
    if (!force && display === signature) return;
    display = signature;
    limits(workArea);
    if (window.isMaximized() || window.isFullScreen()) return;
    const before = window.getBounds();
    const next = boundedWindow(before, workArea);
    if (!sameBounds(before, next)) window.setBounds(next, false);
    base = undefined;
  };
  const scheduleFit = () => {
    clearTimeout(timer);
    timer = setTimeout(() => fit(false), 80);
  };
  const changedDisplay = () => {
    display = "";
    scheduleFit();
  };
  const command = (value: ZoomCommand) => {
    if (alive()) contents.send(zoomCommandChannel, value);
  };
  const keyboard = (event: ElectronEvent, input: Input) => {
    if (input.type !== "keyDown" || input.alt || input.isComposing) return;
    if (!(platform === "darwin" ? input.meta : input.control)) return;
    const key = input.key;
    const action =
      key === "0" || input.code === "Numpad0"
        ? "reset"
        : ["+", "="].includes(key) || input.code === "NumpadAdd"
          ? "increase"
          : ["-", "_"].includes(key) || input.code === "NumpadSubtract"
            ? "decrease"
            : null;
    if (!action) return;
    event.preventDefault();
    command(action);
  };
  const wheel = (event: ElectronEvent) => event.preventDefault();
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    window.off("move", scheduleFit);
    window.off("closed", dispose);
    contents.off("before-input-event", keyboard);
    contents.off("zoom-changed", wheel);
    stopObservingDisplays();
  };
  window.on("move", scheduleFit);
  window.once("closed", dispose);
  contents.on("before-input-event", keyboard);
  contents.on("zoom-changed", wheel);
  const stopObservingDisplays = observeDisplays(displays, changedDisplay);
  fit(true);
  return {
    command,
    dispose,
    apply: (raw: ZoomRequest) => {
      const request = zoomRequestSchema.parse(raw);
      if (!alive()) throw new Error("Window is unavailable.");
      const current = window.getBounds();
      const previous = contents.getZoomFactor();
      const [contentWidth = current.width, contentHeight = current.height] = window.getContentSize();
      const frameWidth = current.width - contentWidth;
      const frameHeight = current.height - contentHeight;
      if (
        !base ||
        Math.abs(base.applied.width - current.width) > 2 ||
        Math.abs(base.applied.height - current.height) > 2 ||
        !request.resizeWindow
      )
        base = { width: contentWidth / previous, height: contentHeight / previous, applied: current };
      const workArea = area();
      limits(workArea);
      contents.setZoomFactor(request.factor);
      if (request.resizeWindow && !window.isMaximized() && !window.isFullScreen()) {
        const width = Math.round(base.width * request.factor + frameWidth);
        const height = Math.round(base.height * request.factor + frameHeight);
        const next = boundedWindow(
          {
            width,
            height,
            x: current.x + (current.width - width) / 2,
            y: current.y + (current.height - height) / 2
          },
          workArea
        );
        if (!sameBounds(next, current)) window.setBounds(next, false);
      }
      base.applied = window.getBounds();
      if (!request.resizeWindow) {
        const [width = base.applied.width, height = base.applied.height] = window.getContentSize();
        base.width = width / request.factor;
        base.height = height / request.factor;
      }
      return contents.getZoomFactor();
    }
  };
}
