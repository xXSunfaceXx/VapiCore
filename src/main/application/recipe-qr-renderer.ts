import type { UtilityProcess } from "electron";
import { qrRenderTextSchema } from "../../shared/application/recipe-qr-contract";
import { inspectQrImage, MAX_QR_EXPORT_PNG_BYTES, QR_EXPORT_SIZE } from "../../shared/application/qr-image";
import { ExchangeError } from "./exchange-error";
export function renderRecipeQrInUtility(text: string, fork: () => UtilityProcess, timeoutMs = 30_000) {
  const input = qrRenderTextSchema.parse(text);
  return new Promise<Buffer>((resolve, reject) => {
    const child = fork();
    let settled = false;
    const finish = (value?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (value) resolve(value);
      else reject(new ExchangeError("EXCHANGE_EXPORT_FAILED"));
    };
    const timer = setTimeout(() => finish(), timeoutMs);
    child.once("spawn", () => {
      if (!settled) {
        try {
          child.postMessage(input);
        } catch {
          finish();
        }
      }
    });
    child.once("message", (value: unknown) => {
      try {
        if (!(value instanceof Uint8Array) || value.length > MAX_QR_EXPORT_PNG_BYTES) return finish();
        const bytes = Buffer.from(value);
        const image = inspectQrImage(bytes);
        finish(
          image.mime === "image/png" && image.width === QR_EXPORT_SIZE && image.height === QR_EXPORT_SIZE
            ? bytes
            : undefined
        );
      } catch {
        finish();
      }
    });
    child.once("exit", () => finish());
    child.once("error", () => finish());
  });
}
