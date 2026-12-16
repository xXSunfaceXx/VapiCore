import { detectImportFile } from "./import-detection";

const parent = process.parentPort;
if (!parent) throw new Error("Import detection requires its parent process.");
parent.once("message", (event) => {
  try {
    parent.postMessage({ ok: true, result: detectImportFile(event.data) });
  } catch {
    parent.postMessage({ ok: false });
  }
});
