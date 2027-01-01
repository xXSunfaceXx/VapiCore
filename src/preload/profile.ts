import { createWorkspaceWindowBridge } from "./workspace-window";
import {
  workspaceWindowChannel,
  workspaceChangedChannel
} from "../shared/application/workspace-window-contract";
import { contextBridge, ipcRenderer } from "electron";
import { createProfileBridge } from "../shared/application/profile-bridge";
import { createDesktopHideBridge } from "./desktop-hide";
import { createDesktopLockBridge } from "./desktop-lock";
import { desktopLockChannel, desktopLockReadyChannel } from "../shared/application/desktop-lock-contract";
import { createDesktopUpdateBridge } from "./desktop-update";
import {
  maintenanceChannel,
  maintenanceReplyChannel,
  installationChannel
} from "../shared/application/update-maintenance-contract";
import "./viewport";
import { readStartupTheme, startupThemeChannel } from "../shared/application/startup-theme-contract";

contextBridge.exposeInMainWorld(
  "vapiCore",
  createProfileBridge((channel, input) => ipcRenderer.invoke(channel, input))
);

contextBridge.exposeInMainWorld(
  "vapiDesktop",
  Object.freeze({
    labelPrintUsesPdf: process.platform === "linux",
    startupTheme: readStartupTheme(() =>
      process.argv.includes("--vapicore-startup-theme")
        ? ipcRenderer.sendSync(startupThemeChannel)
        : undefined
    ),
    ...(process.argv.includes("--vapicore-workspace-windows")
      ? createWorkspaceWindowBridge({
          invoke: (value) => ipcRenderer.invoke(workspaceWindowChannel, value),
          listen: (receive) => {
            const listener = (_event: Electron.IpcRendererEvent, value: unknown) => receive(value);
            ipcRenderer.on(workspaceChangedChannel, listener);
            return () => ipcRenderer.off(workspaceChangedChannel, listener);
          }
        })
      : {}),
    ...createDesktopLockBridge({
      token: () => crypto.randomUUID(),
      ready: (value) => ipcRenderer.send(desktopLockReadyChannel, value),
      listen: (receive) => {
        const listener = (_event: Electron.IpcRendererEvent, value: unknown) => receive(value);
        ipcRenderer.on(desktopLockChannel, listener);
        return () => ipcRenderer.off(desktopLockChannel, listener);
      }
    }),
    ...createDesktopHideBridge({
      listen: (receive) => {
        const listener = (_event: Electron.IpcRendererEvent, token: unknown) => receive(token);
        ipcRenderer.on("vapicore:desktop:prepare-hide", listener);
        return () => ipcRenderer.off("vapicore:desktop:prepare-hide", listener);
      },
      reply: (value) => ipcRenderer.send("vapicore:desktop:prepare-hide-reply", value)
    }),
    ...createDesktopUpdateBridge({
      listen: (receive) => {
        const listener = (_event: Electron.IpcRendererEvent, request: unknown) => receive(request);
        ipcRenderer.on(maintenanceChannel, listener);
        return () => ipcRenderer.off(maintenanceChannel, listener);
      },
      reply: (value) => ipcRenderer.send(maintenanceReplyChannel, value),
      invoke: (value) => ipcRenderer.invoke(installationChannel, value)
    })
  })
);
