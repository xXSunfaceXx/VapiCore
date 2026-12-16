import type { IpcMain, IpcMainEvent } from "electron";
import type { TrustedSenderRegistry } from "../trusted-ipc";
import { startupThemeChannel, startupThemeSchema } from "../../shared/application/startup-theme-contract";

/** Preload reads one validated in-memory enum, without filesystem or database work in synchronous IPC. */
export function registerStartupThemeIpc(options: {
  ipcMain: Pick<IpcMain, "on" | "removeListener">;
  registry: TrustedSenderRegistry;
  documentUrl: string;
  read: () => unknown;
}) {
  const listener = (event: IpcMainEvent, ...args: unknown[]) => {
    let reply: string | null = null;
    try {
      if (args.length || options.registry.assertTrustedSender(event) !== "main") return;
      const address = new URL(event.senderFrame!.url);
      address.hash = "";
      if (address.href !== options.documentUrl) return;
      const value = startupThemeSchema.safeParse(options.read());
      if (value.success) reply = value.data;
    } catch {
      // A rejected preload request gets no preference or profile information.
    } finally {
      // Electron sends a synchronous reply on assignment, so assign exactly once after validation.
      event.returnValue = reply;
    }
  };
  options.ipcMain.on(startupThemeChannel, listener);
  return () => options.ipcMain.removeListener(startupThemeChannel, listener);
}
