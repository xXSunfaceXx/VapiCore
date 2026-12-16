import type { BrowserWindow, IpcMain, IpcMainEvent, WebFrameMain } from "electron";
import type { TrustedSenderRegistry } from "../trusted-ipc";
import { desktopLockChannel, desktopLockReadyChannel } from "../../shared/application/desktop-lock-contract";

const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Registration = { token: string; frame: WebFrameMain; automaticReady: boolean };
type WindowState = { navigating: boolean; registration: Registration | null; detach: () => void };

/** Cached listener availability, never authority to execute the database lock command. */
export function createDesktopLockGuard(options: {
  ipcMain: Pick<IpcMain, "on" | "off">;
  registry: TrustedSenderRegistry;
  documentUrl: string;
  getWindow: () => BrowserWindow | null;
  changed: () => void;
}) {
  let profileActive = false;
  let disposed = false;
  const attached = new Map<BrowserWindow, WindowState>();
  const reset = (state: WindowState) => {
    if (!state.registration) return;
    state.registration = null;
    options.changed();
  };
  const live = (target: BrowserWindow) => !target.isDestroyed() && !target.webContents.isDestroyed();
  const current = (target: BrowserWindow | null): target is BrowserWindow =>
    Boolean(!disposed && profileActive && target && attached.has(target) && live(target));
  const documentMatches = (url: string) => {
    try {
      const address = new URL(url);
      address.hash = "";
      return address.href === options.documentUrl;
    } catch {
      return false;
    }
  };
  const windowReady = (target: BrowserWindow, automatic: boolean) => {
    const state = attached.get(target);
    return Boolean(
      current(target) &&
      state &&
      !state.navigating &&
      state.registration &&
      state.registration.frame === target.webContents.mainFrame &&
      documentMatches(state.registration.frame.url) &&
      (!automatic || state.registration.automaticReady)
    );
  };
  const isReady = (target: BrowserWindow | null, automatic = false) =>
    Boolean(
      target &&
      target === options.getWindow() &&
      windowReady(target, automatic) &&
      (!automatic || [...attached.keys()].every((peer) => !live(peer) || windowReady(peer, true)))
    );
  const receive = (event: IpcMainEvent, ...args: unknown[]) => {
    try {
      const target = [...attached.keys()].find((entry) => entry.webContents === event.sender) ?? null;
      if (
        !current(target) ||
        attached.get(target)!.navigating ||
        args.length !== 1 ||
        options.registry.assertTrustedSender(event) !== "main" ||
        !event.senderFrame ||
        event.senderFrame !== target.webContents.mainFrame ||
        !documentMatches(event.senderFrame.url)
      )
        return;
      const value = args[0];
      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).some((key) => !["token", "ready", "automaticReady"].includes(key)) ||
        !("token" in value) ||
        !("ready" in value) ||
        typeof value.token !== "string" ||
        !tokenPattern.test(value.token) ||
        typeof value.ready !== "boolean" ||
        ("automaticReady" in value && typeof value.automaticReady !== "boolean")
      )
        return;
      const state = attached.get(target)!;
      if (
        "automaticReady" in value &&
        (state.registration?.token !== value.token || state.registration.frame !== event.senderFrame)
      )
        return;
      if (value.ready) {
        const automaticReady = "automaticReady" in value && value.automaticReady === true;
        if (
          state.registration?.token === value.token &&
          state.registration.frame === event.senderFrame &&
          state.registration.automaticReady === automaticReady
        )
          return;
        state.registration = { token: value.token, frame: event.senderFrame, automaticReady };
        options.changed();
      } else if (state.registration?.token === value.token && state.registration.frame === event.senderFrame)
        reset(state);
    } catch {
      // Invalid or already destroyed senders cannot publish readiness.
    }
  };
  options.ipcMain.on(desktopLockReadyChannel, receive);
  return {
    isReady,
    request: (target: BrowserWindow) => {
      if (!isReady(target)) return false;
      const state = attached.get(target)!;
      const registration = state.registration!;
      try {
        target.webContents.send(desktopLockChannel, registration.token);
        return true;
      } catch {
        reset(state);
        return false;
      }
    },
    setProfileActive: (active: boolean) => {
      profileActive = active;
      if (!active) for (const state of attached.values()) reset(state);
    },
    attach: (target: BrowserWindow) => {
      if (disposed || attached.has(target) || !live(target)) return;
      const state: WindowState = { navigating: true, registration: null, detach: () => {} };
      attached.set(target, state);
      const contents = target.webContents;
      const start = (_event: unknown, _url: string, inPlace: boolean, mainFrame: boolean) => {
        if (mainFrame && !inPlace) {
          state.navigating = true;
          reset(state);
        }
      };
      const committed = () => {
        state.navigating = false;
      };
      const lost = () => {
        state.navigating = true;
        reset(state);
      };
      const closed = () => {
        state.detach();
        attached.delete(target);
        if (!disposed && profileActive) options.changed();
      };
      contents.on("did-start-navigation", start);
      contents.on("did-navigate", committed);
      contents.on("render-process-gone", lost);
      contents.on("destroyed", closed);
      target.on("closed", closed);
      state.detach = () => {
        contents.off("did-start-navigation", start);
        contents.off("did-navigate", committed);
        contents.off("render-process-gone", lost);
        contents.off("destroyed", closed);
        target.off("closed", closed);
      };
      if (profileActive) options.changed();
    },
    dispose: () => {
      disposed = true;
      for (const state of attached.values()) state.detach();
      attached.clear();
      options.ipcMain.off(desktopLockReadyChannel, receive);
      options.changed();
    }
  };
}
