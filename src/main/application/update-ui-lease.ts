import { randomUUID } from "node:crypto";
import type { BrowserWindow, IpcMain, IpcMainEvent } from "electron";
import {
  maintenanceChannel,
  maintenanceReplyChannel,
  maintenanceReplySchema,
  type MaintenanceRequest
} from "../../shared/application/update-maintenance-contract";
import { UpdateInstallationError } from "./update-installation";

export function createUpdateUiLease(options: {
  ipcMain: Pick<IpcMain, "on" | "off">;
  getWindow: () => BrowserWindow | null;
  documentUrl: string;
  timeoutMs?: number;
  automaticLock?: boolean;
  preserveDrafts?: boolean;
}) {
  let occupied = false;
  return async () => {
    if (occupied) throw new UpdateInstallationError("UPDATE_INSTALL_BUSY");
    const window = options.getWindow();
    if (!window || window.isDestroyed()) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
    const contents = window.webContents;
    const frame = contents.mainFrame;
    let held = true;
    let revoked = false;
    const leaseId = randomUUID();
    const targetValid = () => {
      try {
        const address = new URL(frame.url);
        address.hash = "";
        return (
          held &&
          !revoked &&
          options.getWindow() === window &&
          !window.isDestroyed() &&
          !contents.isDestroyed() &&
          contents.mainFrame === frame &&
          address.href === options.documentUrl
        );
      } catch {
        return false;
      }
    };
    const revoke = () => {
      revoked = true;
    };
    const request = (action: MaintenanceRequest["action"]) =>
      new Promise<boolean>((resolve) => {
        if (!targetValid()) {
          resolve(false);
          return;
        }
        const requestId = randomUUID();
        let complete = false;
        const finish = (allowed: boolean) => {
          if (complete) return;
          complete = true;
          clearTimeout(timer);
          options.ipcMain.off(maintenanceReplyChannel, receive);
          contents.off("destroyed", lost);
          resolve(allowed && targetValid());
        };
        const lost = () => finish(false);
        const receive = (event: IpcMainEvent, value: unknown, ...extra: unknown[]) => {
          if (event.sender !== contents || event.senderFrame !== frame || extra.length) return;
          const reply = maintenanceReplySchema.safeParse(value);
          if (
            reply.success &&
            reply.data.requestId === requestId &&
            reply.data.leaseId === leaseId &&
            reply.data.action === action
          )
            finish(reply.data.allow);
        };
        const timer = setTimeout(() => finish(false), options.timeoutMs ?? 15_000);
        options.ipcMain.on(maintenanceReplyChannel, receive);
        contents.once("destroyed", lost);
        try {
          contents.send(maintenanceChannel, {
            leaseId,
            requestId,
            action
          });
        } catch {
          finish(false);
        }
      });
    const release = async () => {
      if (!held) return;
      try {
        await request("release");
      } finally {
        held = false;
        occupied = false;
        contents.off("did-start-loading", revoke);
        contents.off("render-process-gone", revoke);
      }
    };
    occupied = true;
    contents.on("did-start-loading", revoke);
    contents.on("render-process-gone", revoke);
    const prepare = options.automaticLock
      ? "prepare-auto-lock"
      : options.preserveDrafts
        ? "prepare-in-place"
        : "prepare";
    if (!(await request(prepare))) {
      await release();
      throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
    }
    return Object.freeze({
      verify: () => request("verify"),
      seal: () => request("seal"),
      commit: async () => {
        if (!(await request("commit"))) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      },
      release
    });
  };
}
