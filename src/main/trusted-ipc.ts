import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from "electron";

type TrustedSenderBinding = {
  role: "main";
  webContents: WebContents;
};

export class TrustedSenderRegistry {
  private readonly bindingsByWebContentsId = new Map<number, TrustedSenderBinding>();

  trackWebContents(webContents: WebContents, roleRaw: string) {
    if (roleRaw !== "main") {
      throw new Error(`IPC window registration rejected: unknown window role ${String(roleRaw)}.`);
    }
    const role = roleRaw;
    const existing = this.bindingsByWebContentsId.get(webContents.id);
    if (existing) {
      if (existing.webContents !== webContents || existing.role !== role) {
        throw new Error(
          `IPC window registration rejected: immutable window role for webContents ${webContents.id}.`
        );
      }
      return;
    }
    this.bindingsByWebContentsId.set(webContents.id, { role, webContents });
    webContents.once("destroyed", () => {
      const current = this.bindingsByWebContentsId.get(webContents.id);
      if (current?.webContents === webContents) {
        this.bindingsByWebContentsId.delete(webContents.id);
      }
    });
  }

  trackWindow(window: BrowserWindow, role: string) {
    this.trackWebContents(window.webContents, role);
  }

  assertTrustedSender(event: Pick<IpcMainInvokeEvent, "sender" | "senderFrame">) {
    const binding = this.bindingsByWebContentsId.get(event.sender.id);
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      event.sender.isDestroyed() ||
      !binding ||
      binding.webContents !== event.sender
    ) {
      throw new Error("IPC request rejected: untrusted sender.");
    }
    return binding.role;
  }
}
