import type { DesktopLockBridge, DesktopLockReadiness } from "../shared/application/desktop-lock-contract";

export function createDesktopLockBridge(port: {
  listen: (receive: (value: unknown) => void) => () => void;
  ready: (value: DesktopLockReadiness) => void;
  token: () => string;
}): DesktopLockBridge {
  let active: { token: string; automaticReady: boolean; stop: () => void } | null = null;
  return Object.freeze({
    onLockRequest: (handler) => {
      active?.stop();
      const token = port.token();
      let listening = true;
      const registration = { token, automaticReady: false, stop: () => {} };
      const detach = port.listen((value) => {
        if (!listening || active !== registration) return;
        if (value === token) handler();
      });
      registration.stop = () => {
        if (!listening) return;
        listening = false;
        detach();
        if (active === registration) active = null;
        port.ready({ token, ready: false });
      };
      active = registration;
      port.ready({ token, ready: true });
      return registration.stop;
    },
    setAutomaticLockReady: (ready) => {
      if (!active || typeof ready !== "boolean" || active.automaticReady === ready) return;
      active.automaticReady = ready;
      port.ready({ token: active.token, ready: true, automaticReady: ready });
    }
  });
}
