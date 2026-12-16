import crypto from "crypto";

export const SCRYPT_KEY_LENGTH = 32;
export const CRYPTO_ERROR_INVALID_KDF_OUTPUT = "E_CRYPTO_INVALID_KDF_OUTPUT";

export const SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 131072,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024
};

export const deriveScryptKey = async (password: string, salt: Buffer, keyLength = SCRYPT_KEY_LENGTH) =>
  await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, keyLength, SCRYPT_OPTIONS, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      if (!Buffer.isBuffer(derivedKey)) {
        reject(new Error(CRYPTO_ERROR_INVALID_KDF_OUTPUT));
        return;
      }
      resolve(derivedKey);
    });
  });
