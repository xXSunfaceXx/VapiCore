const { randomUUID } = require("node:crypto");

const requestChannel = "vapicore:desktop:prepare-hide";
const replyChannel = "vapicore:desktop:prepare-hide-reply";

function createHideGuard(ipcMain, timeoutMs = 2000) {
  const pending = new Map();
  return {
    request: (window) => {
      if (window.isDestroyed()) return Promise.resolve(false);
      const contents = window.webContents;
      if (window.isDestroyed() || contents.isDestroyed()) return Promise.resolve(false);
      if (pending.has(contents)) return pending.get(contents).promise;
      const token = randomUUID();
      let complete;
      const promise = new Promise((resolve) => {
        complete = resolve;
      });
      const finish = (allowed) => {
        clearTimeout(timer);
        ipcMain.off(replyChannel, reply);
        contents.off("destroyed", destroyed);
        pending.delete(contents);
        complete(allowed);
      };
      const reply = (event, value, ...extra) => {
        if (event.sender !== contents || event.senderFrame !== contents.mainFrame || extra.length) return;
        if (
          !value ||
          typeof value !== "object" ||
          Object.keys(value).length !== 2 ||
          value.token !== token ||
          typeof value.allow !== "boolean"
        )
          return;
        finish(value.allow);
      };
      const destroyed = () => finish(false);
      const timer = setTimeout(() => finish(false), timeoutMs);
      pending.set(contents, { promise, finish });
      ipcMain.on(replyChannel, reply);
      contents.once("destroyed", destroyed);
      try {
        contents.send(requestChannel, token);
      } catch {
        finish(false);
      }
      return promise;
    },
    dispose: () => {
      for (const entry of [...pending.values()]) entry.finish(false);
    }
  };
}
module.exports = { createHideGuard, requestChannel, replyChannel };
