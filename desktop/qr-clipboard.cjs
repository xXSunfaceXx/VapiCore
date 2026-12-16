const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { Blob } = require("node:buffer");
const { app, clipboard, ClipboardItem } = require("electron");

const cardName = /^VapiCore-[^/\\]+\.(?:recipe|ingredient)\.qr\.png$/u;
const day = 24 * 60 * 60 * 1000;

function clipboardDirectory() {
  const { FLATPAK_ID, XDG_RUNTIME_DIR } = process.env;
  const flatpak = process.platform === "linux" && FLATPAK_ID === "xyz.vapicore.VapiCore";
  let parent = app.getPath("temp");
  if (flatpak) {
    parent = path.isAbsolute(XDG_RUNTIME_DIR ?? "")
      ? path.join(XDG_RUNTIME_DIR, "app", FLATPAK_ID)
      : path.join(app.getPath("home"), ".var", "app", FLATPAK_ID, "cache");
  }
  return path.join(parent, "vapicore-qr-" + (process.getuid?.() ?? "clipboard"));
}

async function privateDirectory(directory) {
  const stat = await fs.lstat(directory);
  return stat.isDirectory() && (!process.getuid || (stat.uid === process.getuid() && !(stat.mode & 0o077)));
}

async function removeCard(file) {
  await fs.unlink(file).catch(() => {});
  await fs.rmdir(path.dirname(file)).catch(() => {});
}

async function prune(directory) {
  if (!(await privateDirectory(directory))) return;
  const cutoff = Date.now() - day;
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^card-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
    const folder = path.join(directory, entry.name);
    const info = await fs.lstat(folder);
    if (!info.isDirectory() || info.mtimeMs >= cutoff) continue;
    for (const file of await fs.readdir(folder, { withFileTypes: true })) {
      if (file.isFile() && cardName.test(file.name)) await fs.unlink(path.join(folder, file.name));
    }
    await fs.rmdir(folder).catch(() => {});
  }
}

exports.createQrClipboard = () => {
  const directory = clipboardDirectory();
  // The last successful copy stays pasteable after quitting. Remove expired copies on the next launch.
  void prune(directory).catch(() => {});
  let previous;
  return async (bytes, filename) => {
    if (!cardName.test(filename) || path.basename(filename) !== filename) throw new Error("Invalid QR name");
    const formats = { "image/png": new Blob([bytes], { type: "image/png" }) };
    let file;
    try {
      await fs.mkdir(directory, { mode: 0o700, recursive: true });
      if (await privateDirectory(directory)) {
        const folder = await fs.mkdtemp(path.join(directory, "card-"));
        file = path.join(folder, filename);
        await fs.writeFile(file, bytes, { mode: 0o600, flag: "wx" });
        const type = "text/uri-list";
        formats[type] = new Blob([pathToFileURL(file).href + "\r\n"], { type });
      }
    } catch {
      // Image-only receivers can still paste when temporary file storage is unavailable.
      if (file) await removeCard(file);
      file = undefined;
    }
    if (!file && process.platform === "linux") {
      const type = "application/x-kde-suggestedfilename";
      formats[type] = new Blob([filename], { type });
    }
    try {
      await clipboard.write([new ClipboardItem(formats)]);
    } catch (error) {
      if (file) await removeCard(file);
      throw error;
    }
    const replaced = previous;
    previous = file;
    if (replaced) await removeCard(replaced);
  };
};
