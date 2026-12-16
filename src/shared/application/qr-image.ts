export const MAX_QR_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_QR_IMAGE_PIXELS = 4096 * 4096;
export const MAX_QR_IMAGE_SIDE = 8192;
export const QR_DECODE_SIDE = 2200;
export const QR_EXPORT_SIZE = 1024;
export const MAX_QR_EXPORT_PNG_BYTES = 3 * 1024 * 1024;
export const MAX_QR_EXPORT_BYTES = 1200;
export const MAX_QR_TEXT_BYTES = 16_384;
export type QrImageInfo = { mime: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number };

export function inspectQrImage(bytes: Uint8Array): QrImageInfo {
  if (!bytes.length) throw new Error("QR_IMAGE_INVALID");
  if (bytes.length > MAX_QR_IMAGE_BYTES) throw new Error("QR_IMAGE_LIMIT");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));
  const bounded = (mime: QrImageInfo["mime"], width: number, height: number): QrImageInfo => {
    if (
      !width ||
      !height ||
      width > MAX_QR_IMAGE_SIDE ||
      height > MAX_QR_IMAGE_SIDE ||
      width * height > MAX_QR_IMAGE_PIXELS
    )
      throw new Error("QR_IMAGE_LIMIT");
    return { mime, width, height };
  };
  if (
    bytes.length >= 33 &&
    ascii(0, 8) === "\x89PNG\r\n\x1a\n" &&
    view.getUint32(8) === 13 &&
    ascii(12, 4) === "IHDR"
  )
    return bounded("image/png", view.getUint32(16), view.getUint32(20));
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 1 < bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === undefined || marker === 0xda || marker === 0xd9) break;
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8) break;
        return bounded("image/jpeg", view.getUint16(offset + 5), view.getUint16(offset + 3));
      }
      offset += length;
    }
  }
  if (
    bytes.length >= 20 &&
    ascii(0, 4) === "RIFF" &&
    ascii(8, 4) === "WEBP" &&
    view.getUint32(4, true) + 8 === bytes.length
  ) {
    let canvas: QrImageInfo | undefined;
    let picture: QrImageInfo | undefined;
    let offset = 12;
    const uint24 = (position: number) => view.getUint16(position, true) + bytes[position + 2]! * 65536;
    while (offset + 8 <= bytes.length) {
      const kind = ascii(offset, 4);
      const size = view.getUint32(offset + 4, true);
      const data = offset + 8;
      if (data + size + (size % 2) > bytes.length) throw new Error("QR_IMAGE_INVALID");
      if (kind === "VP8X") {
        if (canvas || size !== 10 || bytes[data]! & 2) throw new Error("QR_IMAGE_INVALID");
        canvas = bounded("image/webp", uint24(data + 4) + 1, uint24(data + 7) + 1);
      } else if (kind === "VP8 " || kind === "VP8L") {
        if (picture) throw new Error("QR_IMAGE_INVALID");
        if (kind === "VP8 " && size >= 10 && ascii(data + 3, 3) === "\x9d\x01\x2a")
          picture = bounded(
            "image/webp",
            view.getUint16(data + 6, true) & 0x3fff,
            view.getUint16(data + 8, true) & 0x3fff
          );
        else if (kind === "VP8L" && size >= 5 && bytes[data] === 0x2f) {
          const packed = view.getUint32(data + 1, true);
          picture = bounded("image/webp", (packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
        } else throw new Error("QR_IMAGE_INVALID");
      } else if (kind === "ANIM" || kind === "ANMF") throw new Error("QR_IMAGE_INVALID");
      offset = data + size + (size % 2);
    }
    if (
      offset === bytes.length &&
      picture &&
      (!canvas || (canvas.width === picture.width && canvas.height === picture.height))
    )
      return picture;
  }
  throw new Error("QR_IMAGE_INVALID");
}
