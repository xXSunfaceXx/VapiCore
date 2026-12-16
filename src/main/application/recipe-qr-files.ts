import fs from "node:fs/promises";
import path from "node:path";
import { constants } from "node:fs";
import { inspectQrImage, MAX_QR_IMAGE_BYTES } from "../../shared/application/qr-image";
import { ExchangeError } from "./exchange-error";
export async function readRecipeQrImage(filename: string) {
  if (!path.isAbsolute(filename)) throw new ExchangeError("QR_IMAGE_INVALID");
  const types: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp"
  };
  const mime = types[path.extname(filename).toLowerCase()];
  if (!mime) throw new ExchangeError("QR_IMAGE_INVALID");
  let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
  try {
    const before = await fs.lstat(filename);
    if (!before.isFile() || before.isSymbolicLink()) throw new ExchangeError("QR_IMAGE_INVALID");
    if (!before.size) throw new ExchangeError("QR_IMAGE_INVALID");
    if (before.size > MAX_QR_IMAGE_BYTES) throw new ExchangeError("QR_IMAGE_LIMIT");
    handle = await fs.open(
      filename,
      constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW)
    );
    const opened = await handle.stat();
    if (
      !opened.isFile() ||
      opened.dev !== before.dev ||
      opened.ino !== before.ino ||
      opened.size !== before.size
    )
      throw new ExchangeError("QR_IMAGE_INVALID");
    const bytes = Buffer.alloc(opened.size + 1);
    let read = 0;
    while (read < bytes.length) {
      const next = await handle.read(bytes, read, bytes.length - read, read);
      if (!next.bytesRead) break;
      read += next.bytesRead;
    }
    const after = await handle.stat();
    if (
      read !== opened.size ||
      after.size !== opened.size ||
      after.mtimeMs !== opened.mtimeMs ||
      after.ctimeMs !== opened.ctimeMs
    )
      throw new ExchangeError("QR_IMAGE_INVALID");
    const content = bytes.subarray(0, read);
    if (inspectQrImage(content).mime !== mime) throw new ExchangeError("QR_IMAGE_INVALID");
    return content;
  } catch (error) {
    if (error instanceof ExchangeError) throw error;
    throw new ExchangeError(
      error instanceof Error && error.message === "QR_IMAGE_LIMIT" ? "QR_IMAGE_LIMIT" : "QR_IMAGE_INVALID"
    );
  } finally {
    await handle?.close();
  }
}
