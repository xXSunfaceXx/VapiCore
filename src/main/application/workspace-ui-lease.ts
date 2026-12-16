import type { BrowserWindow, IpcMain } from "electron";
import { createUpdateUiLease } from "./update-ui-lease";
import { UpdateInstallationError } from "./update-installation";

export function createWorkspaceUiLease(options: {
  ipcMain: Pick<IpcMain, "on" | "off">;
  getWindow: () => BrowserWindow | null;
  getWindows?: () => BrowserWindow[];
  documentUrl: string;
  timeoutMs?: number;
}) {
  let occupied = false;
  return async () => {
    if (occupied) throw new UpdateInstallationError("UPDATE_INSTALL_BUSY");
    occupied = true;
    const targets =
      options.getWindows?.() ?? [options.getWindow()].filter((window): window is BrowserWindow => !!window);
    const leases: Array<Awaited<ReturnType<ReturnType<typeof createUpdateUiLease>>>> = [];
    const sameWindows = () => {
      const current = options.getWindows?.() ?? [options.getWindow()];
      return (
        current.length === targets.length &&
        targets.every((window) => current.includes(window) && !window.isDestroyed())
      );
    };
    const reveal = (window: BrowserWindow) => {
      if (window.isDestroyed()) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    };
    let held = true;
    const release = async () => {
      if (!held) return;
      held = false;
      try {
        for (const lease of [...leases].reverse()) await lease.release();
      } finally {
        occupied = false;
      }
    };
    try {
      if (!targets.length) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      for (const window of targets) {
        try {
          leases.push(await createUpdateUiLease({ ...options, getWindow: () => window })());
        } catch (error) {
          reveal(window);
          throw error;
        }
      }
      if (!sameWindows()) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      const verify = async () => {
        if (!held || !sameWindows()) return false;
        for (const [index, lease] of leases.entries()) {
          if (!(await lease.verify())) {
            reveal(targets[index]!);
            return false;
          }
        }
        return true;
      };
      return {
        verify,
        seal: async () => {
          for (const lease of leases) await lease.seal();
        },
        commit: async () => {
          if (!(await verify())) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
          for (const [index, lease] of leases.entries()) {
            try {
              await lease.commit();
            } catch (error) {
              reveal(targets[index]!);
              throw error;
            }
          }
        },
        release
      };
    } catch (error) {
      await release();
      throw error;
    }
  };
}
