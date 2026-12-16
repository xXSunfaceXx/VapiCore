import jsQR from "jsqr";
import { inspectQrImage, QR_DECODE_SIDE, MAX_QR_TEXT_BYTES } from "../../../shared/application/qr-image";
const workerScope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<string>) => Promise<void>) | null;
  postMessage: (message: { text: string } | { error: string }) => void;
};
async function readCode(blob: Blob, width: number, height: number, scanTop: boolean) {
  const regionHeight = scanTop ? width : height;
  const scale = Math.min(1, QR_DECODE_SIDE / Math.max(width, regionHeight));
  const options: ImageBitmapOptions = {
    resizeWidth: Math.max(1, Math.round(width * scale)),
    resizeHeight: Math.max(1, Math.round(regionHeight * scale)),
    imageOrientation: "none"
  };
  const bitmap = scanTop
    ? await createImageBitmap(blob, 0, 0, width, width, options)
    : await createImageBitmap(blob, options);
  let canvas: OffscreenCanvas | undefined;
  try {
    if (bitmap.width > QR_DECODE_SIDE || bitmap.height > QR_DECODE_SIDE) throw new Error("QR_IMAGE_LIMIT");
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("QR_IMAGE_INVALID");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(data.data, data.width, data.height, { inversionAttempts: "attemptBoth" })?.data.trim();
  } finally {
    bitmap.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

workerScope.onmessage = async (event) => {
  try {
    if (typeof event.data !== "string" || event.data.length > 12 * 1024 * 1024)
      throw new Error("QR_IMAGE_LIMIT");
    const binary = atob(event.data);
    const bytes = Uint8Array.from(binary, (value) => value.charCodeAt(0));
    const { mime, width, height } = inspectQrImage(bytes);
    const blob = new Blob([bytes], { type: mime });
    // A long recipe caption should not shrink the code at the top before detection.
    const top = height > width ? await readCode(blob, width, height, true) : undefined;
    const text = top || (await readCode(blob, width, height, false));
    if (!text) throw new Error("QR_NO_CODE");
    if (new TextEncoder().encode(text).length > MAX_QR_TEXT_BYTES) throw new Error("QR_UNSUPPORTED");
    workerScope.postMessage({ text });
  } catch (error) {
    const code =
      error instanceof Error &&
      ["QR_IMAGE_INVALID", "QR_IMAGE_LIMIT", "QR_NO_CODE", "QR_UNSUPPORTED"].includes(error.message)
        ? error.message
        : "QR_IMAGE_INVALID";
    workerScope.postMessage({ error: code });
  }
};
