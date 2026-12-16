const { BrowserWindow, screen } = require("electron");

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );

// Only public data is shown here. The scriptless document has no preload or access to the profile bridge.
function showCertificateConfirmation({ parent, palette, fingerprint, language, text, icon }) {
  if (!/^(?:[A-F0-9]{40}|[A-F0-9]{64})$/.test(fingerprint))
    throw new Error("Invalid certificate fingerprint");
  const zoom = parent.webContents.getZoomFactor();
  const area = screen.getDisplayMatching(parent.getBounds()).workAreaSize;
  const title = text("factorCertificateImport") + " · OpenPGP";
  const modal = new BrowserWindow({
    parent,
    modal: true,
    show: false,
    title,
    icon,
    width: Math.min(area.width, Math.ceil(490 * zoom)),
    height: Math.min(area.height, Math.ceil(300 * zoom)),
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: palette.tokens["--bg"],
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      devTools: false,
      webSecurity: true,
      zoomFactor: zoom,
      partition: "vapicore-certificate-confirmation"
    }
  });
  const colors = Object.entries(palette.tokens)
    .map(([key, value]) => key + ":" + value)
    .join(";");
  const content = `<!doctype html><html lang="${escapeHtml(language)}"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action about:; base-uri 'none'">
    <title>${escapeHtml(title)}</title>
    <style>
    :root{${colors};color-scheme:${palette.mode};font:15px/1.5 system-ui,sans-serif}
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:grid;align-content:center;padding:20px 24px;color:var(--text);background:var(--bg)}
    h1{font-size:1.15rem;font-weight:650;margin:0 0 8px} p{margin:0}
    code{display:block;background:var(--card);border:1px solid var(--border);border-radius:8px;
      padding:10px 12px;margin:12px 0 18px;font:0.92rem/1.55 ui-monospace,monospace;overflow-wrap:anywhere}
    form{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px}
    button{min-height:34px;padding:4px 16px;font:inherit;color:var(--text);background:var(--card);
      border:1px solid var(--border);border-radius:8px;cursor:pointer}
    button:hover{background:var(--button-selected-bg)} button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    .primary{background:var(--button-primary-bg);border-color:var(--button-primary-border);color:var(--button-primary-text)}
    .primary:hover{background:var(--button-primary-bg-hover)}
    </style></head><body><main>
    <h1>OpenPGP</h1><p>${escapeHtml(text("factorCertificateConfirm"))}</p>
    <code dir="ltr">${fingerprint.match(/.{4}/g).join(" ")}</code>
    <form action="about:blank" method="get">
    <button name="choice" value="cancel" autofocus>${escapeHtml(text("factorCertificateCancel"))}</button>
    <button class="primary" name="choice" value="import">${escapeHtml(text("factorCertificateImport"))}</button>
    </form></main></body></html>`;
  modal.setMenu(null);
  const contents = modal.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  return new Promise((resolve) => {
    let approved = false;
    const dismiss = () => {
      if (!modal.isDestroyed()) modal.destroy();
    };
    const ownerContents = parent.webContents;
    ownerContents.once("destroyed", dismiss);
    ownerContents.once("render-process-gone", dismiss);
    const handleChoice = ({ url, isMainFrame }) => {
      if (!isMainFrame || (url !== "about:blank?choice=cancel" && url !== "about:blank?choice=import"))
        return;
      approved = url === "about:blank?choice=import";
      dismiss();
    };
    // Chromium can commit about:blank form submissions without a will-navigate event.
    contents.on("did-start-navigation", handleChoice);
    contents.on("will-navigate", (event) => {
      event.preventDefault();
      handleChoice(event);
    });
    contents.on("before-input-event", (event, key) => {
      if (key.type === "keyDown" && key.key === "Escape") {
        event.preventDefault();
        dismiss();
      }
    });
    contents.once("render-process-gone", dismiss);
    modal.once("closed", () => {
      ownerContents.removeListener("destroyed", dismiss);
      ownerContents.removeListener("render-process-gone", dismiss);
      resolve(approved);
    });
    modal.once("ready-to-show", () => {
      if (!modal.isDestroyed()) modal.show();
    });
    void modal.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(content)).catch(dismiss);
  });
}
module.exports = { showCertificateConfirmation };
