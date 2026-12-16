import fs from "node:fs";
import path from "node:path";
import { qrRenderTextSchema } from "../../shared/application/recipe-qr-contract";
import { renderRecipeQrSymbol } from "./recipe-qr-symbol";

const parent = process.parentPort;
if (!parent) throw new Error("QR renderer requires its parent process.");
parent.once("message", (event) => {
  try {
    const text = qrRenderTextSchema.parse(event.data);
    const logoMask = fs.readFileSync(path.join(__dirname, "../../resources/qr-logo-mask.png"));
    parent.postMessage(renderRecipeQrSymbol(text, logoMask));
  } catch {
    parent.postMessage(null);
  }
});
