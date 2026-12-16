import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const encodeTotpSecret = (secret: Uint8Array) => {
  let accumulator = 0;
  let bits = 0;
  let result = "";
  for (const byte of secret) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet[(accumulator >>> bits) & 31];
    }
  }
  if (bits > 0) result += alphabet[(accumulator << (5 - bits)) & 31];
  return result;
};

export const decodeTotpSecret = (secret: string): Buffer => {
  if (!/^[A-Z2-7]+$/.test(secret)) throw new Error("Invalid TOTP secret encoding.");
  let accumulator = 0;
  let bits = 0;
  const result: number[] = [];
  for (const character of secret) {
    accumulator = (accumulator << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      result.push((accumulator >>> bits) & 255);
    }
  }
  return Buffer.from(result);
};

export const generateTotpSecret = () => randomBytes(20);

export const hotpCode = (secret: Uint8Array, counter: number, digits: 6 | 8 = 6) => {
  if (!Number.isSafeInteger(counter) || counter < 0) throw new Error("Invalid TOTP counter.");
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secret).update(message).digest();
  const offset = digest[digest.length - 1]! & 15;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  digest.fill(0);
  return String(value % 10 ** digits).padStart(digits, "0");
};

export const verifyTotpCode = (
  secret: Uint8Array,
  code: string,
  nowMs: number,
  lastAcceptedStep = -1
): number | null => {
  if (!/^\d{6}$/.test(code) || !Number.isFinite(nowMs) || nowMs < 0) return null;
  const currentStep = Math.floor(nowMs / 30_000);
  let accepted: number | null = null;
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (step < 0 || step <= lastAcceptedStep) continue;
    if (timingSafeEqual(Buffer.from(code), Buffer.from(hotpCode(secret, step)))) accepted = step;
  }
  return accepted;
};
