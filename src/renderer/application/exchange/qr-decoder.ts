import { qrFaultSchema, qrImageSchema, type QrImage } from "../../../shared/application/recipe-qr-contract";
import { MAX_QR_TEXT_BYTES } from "../../../shared/application/qr-image";
import { ApplicationError } from "../operation";
export function decodeRecipeQrImage(
  input: QrImage,
  signal: AbortSignal,
  createWorker = () => new Worker(new URL("./qr-decode.worker.ts", import.meta.url), { type: "module" }),
  timeoutMs = 20_000
) {
  const image = qrImageSchema.parse(input);
  return new Promise<string | null>((resolve, reject) => {
    if (signal.aborted) return resolve(null);
    let worker: Worker;
    try {
      worker = createWorker();
    } catch {
      reject(new ApplicationError("QR_IMAGE_INVALID"));
      return;
    }
    let settled = false;
    const finish = (text: string | null, error?: InstanceType<typeof ApplicationError>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      if (error) reject(error);
      else resolve(text);
    };
    const cancel = () => finish(null);
    const timer = setTimeout(() => finish(null, new ApplicationError("QR_TIMEOUT")), timeoutMs);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = (event) => {
      const result = event.data;
      if (
        result &&
        typeof result.text === "string" &&
        result.text.trim() &&
        new TextEncoder().encode(result.text).length <= MAX_QR_TEXT_BYTES
      )
        finish(result.text);
      else {
        const parsed = qrFaultSchema.safeParse(result?.error);
        finish(null, new ApplicationError(parsed.success ? parsed.data : "QR_IMAGE_INVALID"));
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(null, new ApplicationError("QR_IMAGE_INVALID"));
    };
    worker.onmessageerror = () => finish(null, new ApplicationError("QR_IMAGE_INVALID"));
    try {
      worker.postMessage(image.base64);
    } catch {
      finish(null, new ApplicationError("QR_IMAGE_INVALID"));
    }
  });
}
