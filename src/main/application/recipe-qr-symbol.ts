import QRCode from "qrcode";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { QR_EXPORT_SIZE as size } from "../../shared/application/qr-image";

type Modules = ReturnType<typeof QRCode.create>["modules"];
type LogoMask = ReturnType<typeof PNG.sync.read>;

function drawModules(modules: Modules, moduleSize: number, margin: number) {
  const pixels = Buffer.alloc(size * size * 4, 255);
  for (let row = 0; row < modules.size; row++) {
    const top = margin + row * moduleSize;
    for (let col = 0; col < modules.size; col++) {
      if (!modules.get(row, col)) continue;
      const left = margin + col * moduleSize;
      for (let y = top; y < top + moduleSize; y++) {
        for (let x = left; x < left + moduleSize; x++) {
          pixels.writeUInt32BE(0x000000ff, (y * size + x) * 4);
        }
      }
    }
  }
  return pixels;
}

// Distance in modules from the symbol centre to the nearest reserved cell. The
// circular overlay (including its antialiased edge) must fit inside this radius.
function clearCenterRadius(modules: Modules) {
  const center = modules.size / 2;
  let radius = center;
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (!modules.isReserved(row, col)) continue;
      const dx = Math.max(0, Math.abs(col + 0.5 - center) - 0.5);
      const dy = Math.max(0, Math.abs(row + 0.5 - center) - 0.5);
      radius = Math.min(radius, Math.hypot(dx, dy));
    }
  }
  return radius;
}

// Average the SVG mask coverage over the footprint of one exported pixel.
function logoPixelShade(mask: LogoMask, x: number, y: number, side: number) {
  const left = (x * mask.width) / side;
  const right = ((x + 1) * mask.width) / side;
  const top = (y * mask.height) / side;
  const bottom = ((y + 1) * mask.height) / side;
  let coverage = 0;
  for (let row = Math.floor(top); row < bottom; row++) {
    const height = Math.min(row + 1, bottom) - Math.max(row, top);
    for (let col = Math.floor(left); col < right; col++) {
      const width = Math.min(col + 1, right) - Math.max(col, left);
      coverage += mask.data[4 * (row * mask.width + col)]! * width * height;
    }
  }
  const alpha = coverage / (255 * (right - left) * (bottom - top));
  return Math.round(255 + (36 - 255) * alpha);
}

function overlayLogo(pixels: Buffer, mask: LogoMask, diameter: number) {
  const branded = Buffer.from(pixels);
  const origin = (size - diameter) / 2;
  const radius = diameter / 2;
  const padding = Math.max(2, Math.round(diameter * 0.05));
  const inside = diameter - 2 * padding;
  for (let y = 0; y < diameter; y++) {
    for (let x = 0; x < diameter; x++) {
      const offset = ((origin + y) * size + origin + x) * 4;
      const edge = radius - Math.hypot(x + 0.5 - radius, y + 0.5 - radius);
      if (edge <= -0.5) continue;
      if (edge < padding) {
        // Blend the edge of the white ring into the original black or white module.
        const gray = Math.round(pixels[offset]! + (255 - pixels[offset]!) * Math.min(1, edge + 0.5));
        branded.fill(gray, offset, offset + 3);
        continue;
      }
      branded.fill(logoPixelShade(mask, x - padding, y - padding, inside), offset, offset + 3);
    }
  }
  return branded;
}

function verifiedPng(pixels: Buffer, text: string) {
  const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length);
  if (jsQR(rgba, size, size, { inversionAttempts: "dontInvert" })?.data === text) {
    return PNG.sync.write({ width: size, height: size, data: pixels });
  }
}

function renderMatrix(text: string, modules: Modules, mask: LogoMask) {
  // Four quiet modules on every side, with the largest uniform square that fits for each module.
  const moduleSize = Math.floor(size / (modules.size + 8));
  const margin = Math.floor((size - modules.size * moduleSize) / 2);
  const clearRadius = clearCenterRadius(modules);
  const standardSpan = Math.max(3, 2 * Math.round((modules.size * 0.11 - 1) / 2) + 1);
  // Prefer a matrix with room for the regular logo. Smaller logos are a fallback
  // for decoding, not a way to squeeze the design into an obstructed centre.
  if (Math.round(standardSpan * moduleSize * 0.75) + 1.5 >= clearRadius * moduleSize) return;
  const pixels = drawModules(modules, moduleSize, margin);
  for (const scale of [1.5, 1, 0.7]) {
    // An even diameter centres the circle on the exact shared pixel edges of the 1024px canvas.
    const diameter = 2 * Math.round((standardSpan * moduleSize * scale) / 2);
    const png = verifiedPng(overlayLogo(pixels, mask, diameter), text);
    if (png) return png;
  }
}

export function renderRecipeQrSymbol(text: string, logoMaskPng: Buffer): Buffer {
  const mask = PNG.sync.read(logoMaskPng);
  const choices = (["H", "Q"] as const).map((errorCorrectionLevel) => ({
    errorCorrectionLevel,
    first: QRCode.create(text, { errorCorrectionLevel })
  }));
  // Try both correction levels at their natural size before adding redundant data area.
  // A central alignment mark can rule out several consecutive versions for the logo.
  for (let extra = 0; extra <= 40 - choices[1]!.first.version; extra++) {
    for (const { first, errorCorrectionLevel } of choices) {
      const version = first.version + extra;
      if (version > 40) continue;
      const { modules } = extra === 0 ? first : QRCode.create(text, { version, errorCorrectionLevel });
      const png = renderMatrix(text, modules, mask);
      if (png) return png;
    }
  }
  throw new Error("EXCHANGE_EXPORT_FAILED");
}
