const path = require("node:path");
const { MessageChannelMain, WebContentsView, session } = require("electron");

const page =
  "data:text/html," +
  encodeURIComponent(
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; base-uri 'none'; form-action 'none'\">"
  );
let cardSession;
function getCardSession() {
  if (cardSession) return cardSession;
  cardSession = session.fromPartition("vapicore-recipe-card", { cache: false });
  cardSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  cardSession.setPermissionCheckHandler(() => false);
  cardSession.webRequest.onBeforeRequest((request, answer) => answer({ cancel: request.url !== page }));
  cardSession.on("will-download", (event) => event.preventDefault());
  return cardSession;
}

async function renderRecipeCard(qr, card, signal) {
  signal.throwIfAborted();
  const view = new WebContentsView({
    webPreferences: {
      session: getCardSession(),
      preload: path.join(__dirname, "recipe-qr-card-preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      backgroundThrottling: false
    }
  });
  const contents = view.webContents;
  const { port1, port2 } = new MessageChannelMain();
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  const timeout = AbortSignal.timeout(30_000);
  const lifetime = AbortSignal.any([signal, timeout]);
  const fail = () => Object.assign(new Error("EXCHANGE_EXPORT_FAILED"), { code: "EXCHANGE_EXPORT_FAILED" });
  let abort;
  let transferred = false;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(fail());
      lifetime.addEventListener("abort", abort, { once: true });
      contents.once("render-process-gone", abort);
      contents.once("destroyed", abort);
      port1.once("message", ({ data }) => {
        if (!(data instanceof Uint8Array) || data.length > 3 * 1024 * 1024) reject(fail());
        else resolve(Buffer.from(data));
      });
      port1.start();
      contents
        .loadURL(page)
        .then(() => {
          lifetime.throwIfAborted();
          contents.postMessage("render-recipe-card", { qr, card }, [port2]);
          transferred = true;
        })
        .catch(abort);
    });
  } finally {
    lifetime.removeEventListener("abort", abort);
    port1.close();
    if (!transferred) port2.close();
    if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false });
  }
}
module.exports = { renderRecipeCard };
