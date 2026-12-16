import crypto from "crypto";
import fs from "fs";
import { readBoundedFile } from "./bounded-file";
import path from "path";
import { z } from "zod";
import { hardenPrivateFileSync, writePrivateFileAtomic } from "./private-files";
import { deriveScryptKey, SCRYPT_OPTIONS } from "./crypto-shared";

export { DB_PASSWORD_MIN_LENGTH } from "../shared/constants";
const ENCRYPTED_DB_SUFFIX = ".enc";
const META_FILE_SUFFIX = ".security.json";
const LEGACY_CONTAINER_VERSION = 1;
const AT_REST_ENCRYPTION_VERSION = 2;

const encryptedPayloadSchema = z
  .object({
    kind: z.literal("vapicore-db-encrypted"),
    version: z.literal(LEGACY_CONTAINER_VERSION),
    algorithm: z.literal("aes-256-gcm"),
    kdf: z.object({
      name: z.literal("scrypt"),
      N: z.number().int().positive(),
      r: z.number().int().positive(),
      p: z.number().int().positive()
    }),
    salt: z.string().min(1),
    iv: z.string().min(1),
    tag: z.string().min(1),
    data: z.string().min(1),
    createdAt: z.string().min(1)
  })
  .strict();

const passwordVerifierSchema = z
  .object({
    salt: z.string().min(1),
    hash: z.string().min(1),
    minLength: z.number().int().positive()
  })
  .strict();

const legacyDbSecurityMetaSchema = z
  .object({
    kind: z.literal("vapicore-db-security"),
    version: z.literal(LEGACY_CONTAINER_VERSION),
    mode: z.literal("encrypted"),
    passwordVerifier: passwordVerifierSchema,
    updatedAt: z.string().min(1)
  })
  .strict();

const atRestDbSecurityMetaSchema = z
  .object({
    kind: z.literal("vapicore-db-security"),
    version: z.literal(AT_REST_ENCRYPTION_VERSION),
    mode: z.literal("encrypted"),
    storage: z.literal("sqlite-page"),
    cipher: z.literal("sqlcipher"),
    compatibility: z.literal(4),
    passwordVerifier: passwordVerifierSchema,
    updatedAt: z.string().min(1)
  })
  .strict();

const dbSecurityMetaSchema = z.union([legacyDbSecurityMetaSchema, atRestDbSecurityMetaSchema]);

export type DbSecurityMeta = z.infer<typeof dbSecurityMetaSchema>;

export type DbSecurityPaths = {
  plainPath: string;
  encryptedPath: string;
  metaPath: string;
};

export const resolveDbSecurityPaths = (baseDir: string, dbFileName = "vapicore.db"): DbSecurityPaths => {
  const plainPath = path.join(baseDir, dbFileName);
  return {
    plainPath,
    encryptedPath: `${plainPath}${ENCRYPTED_DB_SUFFIX}`,
    metaPath: `${plainPath}${META_FILE_SUFFIX}`
  };
};

export const removeFileIfExists = (targetPath: string) => {
  try {
    fs.rmSync(targetPath, { force: true });
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
    if (code === "ENOENT") return;
    throw err;
  }
};

export const cleanupSqliteSidecars = (plainPath: string) => {
  removeFileIfExists(`${plainPath}-wal`);
  removeFileIfExists(`${plainPath}-shm`);
};

export const isPlainSqliteFile = (filePath: string) => {
  if (!fs.existsSync(filePath)) return false;
  const header = Buffer.alloc(16);
  const fd = fs.openSync(filePath, "r");
  try {
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    return bytesRead === header.length && header.toString("ascii") === "SQLite format 3\0";
  } finally {
    fs.closeSync(fd);
  }
};

export const readDbSecurityMeta = (metaPath: string): DbSecurityMeta | null => {
  if (!fs.lstatSync(metaPath, { throwIfNoEntry: false })) return null;
  try {
    hardenPrivateFileSync(metaPath);
    const raw = readBoundedFile(metaPath, 64 * 1024, { singleLink: true });
    return dbSecurityMetaSchema.parse(JSON.parse(raw.toString("utf8")));
  } catch {
    throw new Error("Invalid database security metadata.");
  }
};

export const isAtRestDbSecurityMeta = (meta: DbSecurityMeta | null): boolean =>
  meta?.version === AT_REST_ENCRYPTION_VERSION;

export const isLegacyDbSecurityMeta = (meta: DbSecurityMeta | null): boolean =>
  meta?.version === LEGACY_CONTAINER_VERSION;

export const verifyDbPassword = async (meta: DbSecurityMeta, password: string): Promise<boolean> => {
  const salt = Buffer.from(meta.passwordVerifier.salt, "base64");
  const expected = Buffer.from(meta.passwordVerifier.hash, "base64");
  const derived = await deriveScryptKey(password, salt);
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
};

export const encryptDatabaseFile = async (plainPath: string, encryptedPath: string, password: string) => {
  if (!fs.existsSync(plainPath)) {
    throw new Error(`Database file missing (${plainPath}).`);
  }
  cleanupSqliteSidecars(plainPath);
  const candidate = encryptedPath + ".verify-" + crypto.randomUUID();
  try {
    await stageEncryptedBackup(await fs.promises.readFile(plainPath), candidate, password);
    await fs.promises.rename(candidate, encryptedPath);
  } finally {
    removeFileIfExists(candidate);
  }
  removeFileIfExists(plainPath);
  cleanupSqliteSidecars(plainPath);
};

// This function owns the temporary plaintext buffer. The caller owns the
// exclusive staging path and publishes it only after verification and sync.
export const stageEncryptedBackup = async (plainData: Buffer, stage: string, password: string) => {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await deriveScryptKey(password, salt);
  try {
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encryptedData = Buffer.concat([cipher.update(plainData), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = {
      kind: "vapicore-db-encrypted" as const,
      version: LEGACY_CONTAINER_VERSION,
      algorithm: "aes-256-gcm" as const,
      kdf: {
        name: "scrypt" as const,
        N: Number(SCRYPT_OPTIONS.N ?? 131072),
        r: Number(SCRYPT_OPTIONS.r ?? 8),
        p: Number(SCRYPT_OPTIONS.p ?? 1)
      },
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      data: encryptedData.toString("base64"),
      createdAt: new Date().toISOString()
    };
    await fs.promises.writeFile(stage, JSON.stringify(payload), { flag: "wx", mode: 0o600 });
    const verified = await readEncryptedBackup(stage, password);
    try {
      if (!verified.equals(plainData))
        throw new Error("Encrypted database verification failed (integrity mismatch).");
    } finally {
      verified.fill(0);
    }
  } finally {
    key.fill(0);
    plainData.fill(0);
  }
};

export const readEncryptedBackup = async (encryptedPath: string, password: string) => {
  if (!fs.existsSync(encryptedPath)) {
    throw new Error(`Encrypted database file missing (${encryptedPath}).`);
  }
  const raw = await fs.promises.readFile(encryptedPath, "utf8");
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("Encrypted database is corrupted (invalid JSON).");
  }
  const parsed = encryptedPayloadSchema.safeParse(parsedRaw);
  if (!parsed.success) {
    throw new Error("Encrypted database is corrupted (invalid payload).");
  }
  const salt = Buffer.from(parsed.data.salt, "base64");
  const iv = Buffer.from(parsed.data.iv, "base64");
  const tag = Buffer.from(parsed.data.tag, "base64");
  const encryptedData = Buffer.from(parsed.data.data, "base64");
  const key = await deriveScryptKey(password, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  let decrypted: Buffer;
  try {
    decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
  } catch {
    throw new Error("Password is incorrect or the database file is corrupted.");
  } finally {
    key.fill(0);
  }
  return decrypted;
};

export const decryptDatabaseFile = async (encryptedPath: string, plainPath: string, password: string) => {
  const data = await readEncryptedBackup(encryptedPath, password);
  try {
    await writePrivateFileAtomic(plainPath, data);
  } finally {
    data.fill(0);
  }
};
