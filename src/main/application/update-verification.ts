import fs from "node:fs";
import { createHash, KeyObject, verify } from "node:crypto";
import semver from "semver";
import {
  UPDATE_MANIFEST_MAX_BYTES,
  UPDATE_PAYLOAD_MAX_BYTES,
  UPDATE_SIGNATURE_CONTEXT,
  updateEnvelopeSchema,
  updatePayloadSchema,
  updateTargetSchema,
  type UpdateArtifact,
  type UpdateManifest,
  type UpdateTarget
} from "../../shared/application/update-contract";

type UpdateVerificationCode =
  | "UPDATE_NOT_CONFIGURED"
  | "UPDATE_METADATA_INVALID"
  | "UPDATE_KEY_UNKNOWN"
  | "UPDATE_SIGNATURE_INVALID"
  | "UPDATE_MANIFEST_EXPIRED"
  | "UPDATE_CLOCK_INVALID"
  | "UPDATE_MANIFEST_UNVERIFIED"
  | "UPDATE_ARTIFACT_INVALID";
export class UpdateVerificationError extends Error {
  constructor(readonly code: UpdateVerificationCode) {
    super(code);
  }
}
const verifiedManifests = new WeakSet<UpdateManifest>();
const verifiedArtifacts = new WeakMap<UpdateArtifact, UpdateManifest>();
const fail = (code: UpdateVerificationCode): never => {
  throw new UpdateVerificationError(code);
};
const base64 = (value: string) => {
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return fail("UPDATE_METADATA_INVALID");
  const buffer = Buffer.from(value, "base64");
  if (buffer.toString("base64") !== value) return fail("UPDATE_METADATA_INVALID");
  return buffer;
};
const checkClock = (manifest: UpdateManifest, now: number) => {
  if (!Number.isFinite(now) || now < 0 || Date.parse(manifest.issuedAt) > now + 5 * 60 * 1000)
    fail("UPDATE_CLOCK_INVALID");
};
const checkTime = (manifest: UpdateManifest, now: number) => {
  checkClock(manifest, now);
  if (Date.parse(manifest.expiresAt) <= now) fail("UPDATE_MANIFEST_EXPIRED");
};

function createSignedManifestVerifier(keys: readonly { id: string; key: KeyObject }[]) {
  if (!keys.length || keys.length > 8) return fail("UPDATE_NOT_CONFIGURED");
  const trusted = new Map<string, KeyObject>();
  for (const entry of keys) {
    if (
      !/^[a-zA-Z0-9_-]{1,64}$/.test(entry.id) ||
      trusted.has(entry.id) ||
      !(entry.key instanceof KeyObject) ||
      entry.key.type !== "public" ||
      entry.key.asymmetricKeyType !== "ed25519"
    )
      return fail("UPDATE_NOT_CONFIGURED");
    trusted.set(entry.id, entry.key);
  }
  return (input: Uint8Array): UpdateManifest => {
    if (!input.byteLength || input.byteLength > UPDATE_MANIFEST_MAX_BYTES)
      return fail("UPDATE_METADATA_INVALID");
    try {
      const envelope = updateEnvelopeSchema.parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input))
      );
      const publicKey = trusted.get(envelope.keyId);
      if (!publicKey) return fail("UPDATE_KEY_UNKNOWN");
      const payload = base64(envelope.payload);
      const signature = base64(envelope.signature);
      if (payload.byteLength > UPDATE_PAYLOAD_MAX_BYTES || signature.byteLength !== 64)
        return fail("UPDATE_METADATA_INVALID");
      if (
        !verify(null, Buffer.concat([Buffer.from(UPDATE_SIGNATURE_CONTEXT), payload]), publicKey, signature)
      )
        return fail("UPDATE_SIGNATURE_INVALID");
      const parsed = updatePayloadSchema.parse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload))
      );
      return Object.freeze({
        ...parsed,
        artifacts: Object.freeze(
          parsed.artifacts.map((artifact) =>
            Object.freeze({
              ...artifact,
              ...(artifact.appImage ? { appImage: Object.freeze(artifact.appImage) } : {})
            })
          )
        )
      });
    } catch (error) {
      if (error instanceof UpdateVerificationError) throw error;
      return fail("UPDATE_METADATA_INVALID");
    }
  };
}

export function createUpdateVerifier(keys: readonly { id: string; key: KeyObject }[], now = Date.now) {
  const verifySigned = createSignedManifestVerifier(keys);
  return (input: Uint8Array): UpdateManifest => {
    const manifest = verifySigned(input);
    checkTime(manifest, now());
    verifiedManifests.add(manifest);
    for (const artifact of manifest.artifacts) verifiedArtifacts.set(artifact, manifest);
    return manifest;
  };
}

export function createUpdateReceiptVerifier(keys: readonly { id: string; key: KeyObject }[], now = Date.now) {
  const verifySigned = createSignedManifestVerifier(keys);
  return (input: Uint8Array): UpdateManifest => {
    const manifest = verifySigned(input);
    checkClock(manifest, now());
    return manifest;
  };
}

// Manifest v1 requires distinct names for the two CPUs. The release signature
// covers the exact Universal filename, and any Intel alias must be identical.
function macImage(manifest: UpdateManifest, arch: UpdateTarget["arch"]) {
  const image = (cpu: UpdateTarget["arch"]) =>
    manifest.artifacts.find((a) => a.platform === "darwin" && a.format === "dmg" && a.arch === cpu);
  const arm = image("arm64");
  const intel = image("x64");
  if (arm?.name !== `VapiCore-${manifest.version}-darwin-universal.dmg`) return arch === "x64" ? intel : arm;
  if (
    !arm.sparkleSignature ||
    !arm.macBuildNumber ||
    (intel &&
      (arm.sha256 !== intel.sha256 ||
        arm.size !== intel.size ||
        arm.sparkleSignature !== intel.sparkleSignature ||
        arm.macBuildNumber !== intel.macBuildNumber))
  )
    return fail("UPDATE_METADATA_INVALID");
  return arch === "x64" && intel ? intel : arm;
}

export function verifyMacUpdateReceipt(
  keys: readonly { id: string; key: KeyObject }[],
  proof: Uint8Array,
  arch: UpdateTarget["arch"]
) {
  const manifest = createUpdateReceiptVerifier(keys)(proof);
  return { manifest, artifact: macImage(manifest, arch) };
}

export function selectUpdateArtifact(
  manifest: UpdateManifest,
  target: UpdateTarget,
  now = Date.now()
): UpdateArtifact | null {
  if (!verifiedManifests.has(manifest)) return fail("UPDATE_MANIFEST_UNVERIFIED");
  checkTime(manifest, now);
  const parsed = updateTargetSchema.safeParse(target);
  if (!parsed.success) return fail("UPDATE_METADATA_INVALID");
  if (
    !semver.gt(manifest.version, target.currentVersion) ||
    (target.channel === "stable" && manifest.channel !== "stable")
  )
    return null;
  if (target.platform === "darwin" && target.format === "dmg") return macImage(manifest, target.arch) ?? null;
  return (
    manifest.artifacts.find(
      (artifact) =>
        artifact.platform === target.platform &&
        artifact.arch === target.arch &&
        artifact.format === target.format
    ) ?? null
  );
}

export async function verifyUpdateArtifact(
  filename: string,
  artifact: UpdateArtifact,
  signal?: AbortSignal,
  now = Date.now
) {
  const manifest = verifiedArtifacts.get(artifact);
  if (!manifest) return fail("UPDATE_MANIFEST_UNVERIFIED");
  checkTime(manifest, now());
  signal?.throwIfAborted();
  const original = await fs.promises.lstat(filename);
  if (!original.isFile() || original.nlink !== 1 || original.size !== artifact.size)
    return fail("UPDATE_ARTIFACT_INVALID");
  const handle = await fs.promises.open(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  const sameFile = (stat: fs.Stats) =>
    stat.isFile() &&
    stat.nlink === 1 &&
    stat.dev === original.dev &&
    stat.ino === original.ino &&
    stat.size === original.size &&
    stat.mtimeMs === original.mtimeMs &&
    stat.ctimeMs === original.ctimeMs;
  try {
    if (!sameFile(await handle.stat())) return fail("UPDATE_ARTIFACT_INVALID");
    const hash = createHash("sha256");
    let received = 0;
    const buffer = Buffer.alloc(64 * 1024);
    while (received < artifact.size) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(
        buffer,
        0,
        Math.min(buffer.length, artifact.size - received),
        received
      );
      if (!bytesRead) return fail("UPDATE_ARTIFACT_INVALID");
      received += bytesRead;
      hash.update(buffer.subarray(0, bytesRead));
    }
    signal?.throwIfAborted();
    if (
      !sameFile(await handle.stat()) ||
      !sameFile(await fs.promises.lstat(filename)) ||
      hash.digest("hex") !== artifact.sha256
    )
      return fail("UPDATE_ARTIFACT_INVALID");
    checkTime(manifest, now());
    return { bytes: received, sha256: artifact.sha256 };
  } finally {
    await handle.close();
  }
}
