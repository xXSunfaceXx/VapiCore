import { contextBridge, webFrame, ipcRenderer } from "electron";
import { listenZoomCommands } from "./zoom-commands";
import type { ZoomCommand } from "../shared/application/scale-contract";

contextBridge.exposeInMainWorld(
  "vapiViewport",
  Object.freeze({
    getZoomFactor: () => webFrame.getZoomFactor(),
    onCommand: (receive: (command: ZoomCommand) => void) =>
      listenZoomCommands(receive, (channel, callback) => {
        ipcRenderer.on(channel, callback);
        return () => {
          ipcRenderer.removeListener(channel, callback);
        };
      })
  })
);
