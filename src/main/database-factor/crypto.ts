import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual
} from "node:crypto";
import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type {
  DatabaseFactorFault,
  DatabaseFactorKind
} from "../../shared/application/database-factor-contract";

export class DatabaseFactorError extends Error {
  constructor(readonly code: DatabaseFactorFault) {
    super(code);
  }
}
export const factorError = (code: DatabaseFactorFault): never => {
  throw new DatabaseFactorError(code);
};
export const hex32 = z.string().regex(/^[a-f0-9]{64}$/);
const methodDescriptorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("keyfile"), digest: hex32 }).strict(),
  z
    .object({
      kind: z.literal("fido2"),
      credential: z.string().regex(/^(?:[a-f0-9]{2}){16,1024}$/),
      publicKey: z.string().regex(/^[a-f0-9]{128}$/),
      salt: hex32,
      uv: z.literal(true)
    })
    .strict(),
  z
    .object({
      kind: z.literal("openpgp"),
      fingerprint: z.string().regex(/^[A-F0-9]{40,64}$/),
      wrapped: z
        .string()
        .regex(/^[A-Za-z0-9+/]+={0,2}$/)
        .min(32)
        .max(16384)
    })
    .strict()
]);
export const factorDescriptorSchema = z.union([
  z.object({ kind: z.literal("none") }).strict(),
  methodDescriptorSchema
]);
export type FactorDescriptor = z.infer<typeof factorDescriptorSchema>;
export type FactorMaterial = { descriptor: FactorDescriptor; secret: Buffer | null };
const slotSchema = z
  .object({
    descriptor: methodDescriptorSchema,
    nonce: z.string().regex(/^[a-f0-9]{24}$/),
    ciphertext: hex32,
    tag: z.string().regex(/^[a-f0-9]{32}$/)
  })
  .strict();
const alternativesSchema = z
  .object({
    kind: z.literal("alternatives"),
    authenticator: hex32,
    slots: z
      .array(slotSchema)
      .min(2)
      .max(3)
      .refine((slots) => new Set(slots.map((slot) => slot.descriptor.kind)).size === slots.length)
  })
  .strict();
const accessSchema = z.union([factorDescriptorSchema, alternativesSchema]);
export type AccessDescriptor = z.infer<typeof accessSchema>;
export type AccessMaterial = { descriptor: AccessDescriptor; secret: Buffer | null };
export const MAX_PUBLIC_CERTIFICATE_BYTES = 128 * 1024;
const maxEncodedCertificate = 4 * Math.ceil(MAX_PUBLIC_CERTIFICATE_BYTES / 3);
const publicCertificateSchema = z
  .object({
    fingerprint: z.string().regex(/^(?:[A-F0-9]{40}|[A-F0-9]{64})$/),
    data: z
      .string()
      .min(4)
      .max(maxEncodedCertificate)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .refine(
        (data) => data.length % 4 === 0 && Buffer.byteLength(data, "base64") <= MAX_PUBLIC_CERTIFICATE_BYTES
      )
  })
  .strict();
export type PublicCertificate = z.infer<typeof publicCertificateSchema>;
// One OpenPGP method per set, with room for its predecessor during an interrupted rekey.
// The optional public copy can be replaced via the picker. Invalid access descriptors still fail closed.
const certificatesSchema = z
  .array(publicCertificateSchema)
  .min(1)
  .max(2)
  .refine((certs) => new Set(certs.map((cert) => cert.fingerprint)).size === certs.length)
  .optional()
  .catch(undefined);
export const factorManifestSchema = z.discriminatedUnion("version", [
  z
    .object({
      kind: z.literal("vapicore-database-factor"),
      version: z.literal(1),
      current: factorDescriptorSchema,
      previous: factorDescriptorSchema.optional(),
      certificates: certificatesSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("vapicore-database-factor"),
      version: z.literal(2),
      current: accessSchema,
      previous: accessSchema.optional(),
      certificates: certificatesSchema
    })
    .strict()
]);
export type FactorManifest = z.infer<typeof factorManifestSchema>;
export const FACTOR_SUFFIX = ".access.json";
export const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
// Use the reader's field order for both pending and persisted descriptors.
// Access sets may be assembled with slots before the authenticator in memory.
export const descriptorRevision = (manifest: FactorManifest | null) =>
  hash(JSON.stringify(manifest === null ? null : factorManifestSchema.parse(manifest)));

export function factorManifest(
  current: AccessDescriptor,
  previous?: AccessDescriptor,
  available: PublicCertificate[] = []
): FactorManifest {
  const kind = "vapicore-database-factor";
  const certificates = available.filter(({ fingerprint }) =>
    [current, previous].some((access) => pgpMethod(access)?.fingerprint === fingerprint)
  );
  const extra = certificates.length ? { certificates } : {};
  if (current.kind === "alternatives" || previous?.kind === "alternatives")
    return { kind, version: 2, current, ...(previous && { previous }), ...extra };
  return { kind, version: 1, current, ...(previous && { previous }), ...extra };
}

export const descriptorsOf = (access: AccessDescriptor) =>
  access.kind === "alternatives" ? access.slots.map((slot) => slot.descriptor) : [access];
export const pgpMethod = (access?: AccessDescriptor) =>
  access && descriptorsOf(access).find((method) => method.kind === "openpgp");
export function publicCertificateFor(saved: FactorManifest | null, previous = false) {
  const fingerprint = pgpMethod(previous ? saved?.previous : saved?.current)?.fingerprint;
  return saved?.certificates?.find((cert) => cert.fingerprint === fingerprint);
}

export function factorInfo(saved: FactorManifest | null) {
  const current = saved?.current ?? { kind: "none" as const };
  const previous = saved?.previous;
  return {
    kind: descriptorsOf(current)[0]!.kind,
    revision: descriptorRevision(saved),
    recovery: Boolean(previous),
    ...(publicCertificateFor(saved) && { hasPublicCertificate: true as const }),
    ...(publicCertificateFor(saved, true) && { previousHasPublicCertificate: true as const }),
    ...(current.kind === "alternatives" && { kinds: current.slots.map((slot) => slot.descriptor.kind) }),
    ...(previous && { previousKind: descriptorsOf(previous)[0]!.kind }),
    ...(previous?.kind === "alternatives" && {
      previousKinds: previous.slots.map((slot) => slot.descriptor.kind)
    })
  };
}

// Password hardening remains SQLCipher's per-file PBKDF2. A random 256-bit possession
// secret is the HMAC key, so neither a password verifier nor a password-only slot exists.
export function compositePassword(password: string, material: AccessMaterial): string {
  if (material.descriptor.kind === "none") return password;
  if (material.secret?.length !== 32) return factorError("DB_FACTOR_REQUIRED");
  if (material.descriptor.kind === "alternatives")
    return createHmac("sha256", material.secret)
      .update("VapiCore/database-factor/v2/database\0")
      .update(password, "utf8")
      .digest("hex");
  return createHmac("sha256", material.secret)
    .update("VapiCore/database-factor/v1\0")
    .update(material.descriptor.kind)
    .update("\0")
    .update(password, "utf8")
    .digest("hex");
}

// Each independent possession secret seals the same random profile factor. The
// password enters only the SQLCipher key derivation and is never verified by a slot.
const slotKey = (secret: Buffer) =>
  createHmac("sha256", secret).update("VapiCore/database-factor/v2/wrap\0").digest();
const slotAad = (descriptor: FactorDescriptor) =>
  Buffer.from(JSON.stringify(factorDescriptorSchema.parse(descriptor)), "utf8");
const authenticateSlots = (root: Buffer, slots: z.infer<typeof slotSchema>[]) =>
  createHmac("sha256", root)
    .update("VapiCore/database-factor/v2/methods\0")
    .update(JSON.stringify(slots.map((slot) => slotSchema.parse(slot))))
    .digest();

function sealSlot(material: AccessMaterial, root: Buffer): z.infer<typeof slotSchema> {
  if (
    material.descriptor.kind === "none" ||
    material.descriptor.kind === "alternatives" ||
    material.secret?.length !== 32
  )
    return factorError("DB_FACTOR_REQUIRED");
  const nonce = randomBytes(12);
  const key = slotKey(material.secret);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(slotAad(material.descriptor));
    const encrypted = Buffer.concat([cipher.update(root), cipher.final()]);
    return {
      descriptor: material.descriptor,
      nonce: nonce.toString("hex"),
      ciphertext: encrypted.toString("hex"),
      tag: cipher.getAuthTag().toString("hex")
    };
  } finally {
    key.fill(0);
  }
}

export function openAccessMaterial(access: AccessDescriptor, method: FactorMaterial): AccessMaterial {
  if (access.kind !== "alternatives") return method;
  const slot = access.slots.find((item) => item.descriptor.kind === method.descriptor.kind);
  if (!slot || method.secret?.length !== 32) return factorError("DB_FACTOR_INVALID");
  const key = slotKey(method.secret);
  let plain: Buffer | undefined;
  try {
    const cipher = createDecipheriv("aes-256-gcm", key, Buffer.from(slot.nonce, "hex"));
    cipher.setAAD(slotAad(slot.descriptor));
    cipher.setAuthTag(Buffer.from(slot.tag, "hex"));
    plain = cipher.update(Buffer.from(slot.ciphertext, "hex"));
    cipher.final();
    if (!timingSafeEqual(authenticateSlots(plain, access.slots), Buffer.from(access.authenticator, "hex")))
      return factorError("DB_FACTOR_INVALID");
    return { descriptor: access, secret: Buffer.from(plain) };
  } catch {
    return factorError("DB_FACTOR_INVALID");
  } finally {
    key.fill(0);
    plain?.fill(0);
  }
}

export const copyAccessMaterial = ({ descriptor, secret }: AccessMaterial): AccessMaterial => ({
  descriptor,
  secret: secret ? Buffer.from(secret) : null
});

export function updatedAccessMaterial(
  current: AccessMaterial | null,
  method: AccessMaterial
): AccessMaterial {
  if (method.descriptor.kind === "alternatives" || method.descriptor.kind === "none")
    return factorError("DB_FACTOR_CHANGED");
  if (!current || current.descriptor.kind === "none" || current.descriptor.kind === method.descriptor.kind)
    return copyAccessMaterial(method);
  if (current.secret?.length !== 32) return factorError("DB_FACTOR_REQUIRED");
  const previous = current.descriptor;
  // Replacing a member of a set requires revoking its access first.
  if (
    previous.kind === "alternatives" &&
    previous.slots.some((slot) => slot.descriptor.kind === method.descriptor.kind)
  )
    return factorError("DB_FACTOR_REMOVE_FIRST");
  const root = previous.kind === "alternatives" ? Buffer.from(current.secret) : randomBytes(32);
  try {
    const retained = previous.kind === "alternatives" ? previous.slots : [sealSlot(current, root)];
    const slots = [...retained, sealSlot(method, root)];
    return {
      descriptor: {
        kind: "alternatives",
        slots,
        authenticator: authenticateSlots(root, slots).toString("hex")
      },
      secret: root
    };
  } catch (error) {
    root.fill(0);
    throw error;
  }
}

// Simply deleting slots would leave a saved companion usable with a revoked key.
// Verify each survivor against the live session and build its replacement set from scratch.
export async function retainedAccessMaterial(
  current: AccessMaterial,
  removed: readonly Exclude<DatabaseFactorKind, "none">[],
  unlock: (descriptor: FactorDescriptor) => Promise<FactorMaterial>
): Promise<AccessMaterial> {
  const access = current.descriptor;
  const methods = descriptorsOf(access);
  if (
    !removed.length ||
    new Set(removed).size !== removed.length ||
    removed.some((kind) => !methods.some((method) => method.kind === kind))
  )
    return factorError("DB_FACTOR_INVALID");
  if (removed.length === methods.length) return { descriptor: { kind: "none" }, secret: null };
  if (access.kind !== "alternatives" || current.secret?.length !== 32)
    return factorError("DB_FACTOR_CHANGED");
  let retained: AccessMaterial | null = null;
  try {
    for (const { descriptor } of access.slots) {
      if (removed.includes(descriptor.kind)) continue;
      const method = await unlock(descriptor);
      try {
        if (!isDeepStrictEqual(descriptor, method.descriptor)) return factorError("DB_FACTOR_INVALID");
        const proof = openAccessMaterial(access, method);
        try {
          if (!proof.secret || !timingSafeEqual(current.secret, proof.secret))
            return factorError("DB_FACTOR_CHANGED");
        } finally {
          proof.secret?.fill(0);
        }
        const next = updatedAccessMaterial(retained, method);
        retained?.secret?.fill(0);
        retained = next;
      } finally {
        method.secret?.fill(0);
      }
    }
    if (!retained) return factorError("DB_FACTOR_INVALID");
    return retained;
  } catch (error) {
    retained?.secret?.fill(0);
    throw error;
  }
}

export function readBoundedPrivateInput(filename: string, maximum: number): Buffer {
  const before = fs.lstatSync(filename);
  if (!before.isFile() || before.nlink !== 1 || before.size < 1 || before.size > maximum)
    return factorError("DB_FACTOR_INVALID");
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fs.fstatSync(fd);
    if (
      !opened.isFile() ||
      opened.dev !== before.dev ||
      opened.ino !== before.ino ||
      opened.size !== before.size
    )
      return factorError("DB_FACTOR_CHANGED");
    const bytes = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!count) return factorError("DB_FACTOR_CHANGED");
      offset += count;
    }
    const after = fs.fstatSync(fd);
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs)
      return factorError("DB_FACTOR_CHANGED");
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}

export const keyFileSchema = z
  .object({
    kind: z.literal("vapicore-keyfile"),
    version: z.literal(1),
    secret: hex32,
    checksum: hex32
  })
  .strict();
export const makeKeyFile = (secret = randomBytes(32)) => {
  if (secret.length !== 32) return factorError("DB_FACTOR_INVALID");
  return Buffer.from(
    JSON.stringify({
      kind: "vapicore-keyfile",
      version: 1,
      secret: secret.toString("hex"),
      checksum: hash(secret)
    }) + "\n"
  );
};
export function parseKeyFile(bytes: Buffer): FactorMaterial {
  try {
    if (bytes.length > 4096) return factorError("DB_FACTOR_INVALID");
    const file = keyFileSchema.parse(JSON.parse(bytes.toString("utf8")));
    const secret = Buffer.from(file.secret, "hex");
    if (!timingSafeEqual(Buffer.from(file.checksum, "hex"), Buffer.from(hash(secret), "hex"))) {
      secret.fill(0);
      return factorError("DB_FACTOR_INVALID");
    }
    return { descriptor: { kind: "keyfile", digest: file.checksum }, secret };
  } catch {
    return factorError("DB_FACTOR_INVALID");
  }
}

export function readFactorManifest(databasePath: string): FactorManifest | null {
  const filename = databasePath + FACTOR_SUFFIX;
  if (!fs.lstatSync(filename, { throwIfNoEntry: false })) return null;
  try {
    return factorManifestSchema.parse(
      JSON.parse(readBoundedPrivateInput(filename, 65536 + 2 * maxEncodedCertificate).toString("utf8"))
    );
  } catch {
    return factorError("DB_FACTOR_INVALID");
  }
}
