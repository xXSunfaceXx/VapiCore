import path from "node:path";
import fs from "node:fs/promises";
import { createPublicKey, KeyObject, sign } from "node:crypto";
import { z } from "zod";
import {
  UPDATE_MANIFEST_MAX_BYTES,
  UPDATE_PAYLOAD_MAX_BYTES,
  UPDATE_SIGNATURE_CONTEXT,
  updateArchitectureSchema,
  updateChannelSchema,
  updateEnvelopeSchema,
  updateFormatSchema,
  updatePayloadSchema,
  updatePlatformSchema,
  updateVersionSchema
} from "../../shared/application/update-contract";
import { checkUpdateAbort, hashInstallFile, watchInstallParents } from "./update-install-files";
import { createUpdateVerifier } from "./update-verification";
import { verifyPortableExecutable, verifyWindowsInstaller } from "./portable-executable";
import { readLinuxPortableArchive } from "./update-linux-archive";

export const releaseSigningPlanSchema = z.strictObject({
  version: updateVersionSchema,
  channel: updateChannelSchema,
  issuedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  keyId: updateEnvelopeSchema.shape.keyId,
  artifacts: z
    .array(
      z.strictObject({
        filename: z.string().min(1).max(4096),
        platform: updatePlatformSchema,
        arch: updateArchitectureSchema,
        format: updateFormatSchema,
        macBuildNumber: z.number().int().positive().max(2147483647).optional()
      })
    )
    .min(1)
    .max(32)
});

export async function signUpdateRelease(input: unknown, key: KeyObject, signal?: AbortSignal) {
  const plan = releaseSigningPlanSchema.parse(input);
  if (!(key instanceof KeyObject) || key.type !== "private" || key.asymmetricKeyType !== "ed25519")
    throw new Error("UPDATE_SIGNING_KEY_INVALID");
  const files: Awaited<ReturnType<typeof hashInstallFile>>[] = [];
  const parents: Array<() => void> = [];
  const artifacts = [];
  for (const artifact of plan.artifacts) {
    checkUpdateAbort(signal);
    if (!path.isAbsolute(artifact.filename) || path.normalize(artifact.filename) !== artifact.filename)
      throw new Error("UPDATE_SIGNING_PATH_INVALID");
    const verifyParent = watchInstallParents(path.dirname(artifact.filename));
    const file = await hashInstallFile(
      artifact.filename,
      artifact.format === "portable-zip" ? 0xfffffffe : 8 * 1024 ** 3,
      signal
    );
    verifyParent();
    if (artifact.format === "appimage" && artifact.platform === "linux")
      verifyPortableExecutable(artifact.filename, `linux-${artifact.arch}`);
    if (artifact.format === "nsis" && artifact.platform === "win32")
      verifyWindowsInstaller(artifact.filename, artifact.arch);
    files.push(file);
    parents.push(verifyParent);
    const appImage =
      artifact.platform === "linux" && artifact.format === "portable-zip"
        ? await readLinuxPortableArchive(artifact.filename, artifact.arch, { signal, verify: verifyParent })
        : undefined;
    file.verify();
    let sparkleSignature: string | undefined;
    if (artifact.platform === "darwin" && artifact.format === "dmg") {
      if (!artifact.macBuildNumber) throw new Error("UPDATE_SIGNING_MAC_BUILD_REQUIRED");
      if (file.stat.size > 0xfffffffe) throw new Error("UPDATE_SIGNING_SIZE_INVALID");
      const archive = await fs.readFile(artifact.filename);
      file.verify();
      sparkleSignature = sign(null, archive, key).toString("base64");
    }
    artifacts.push({
      platform: artifact.platform,
      arch: artifact.arch,
      format: artifact.format,
      name: path.basename(artifact.filename),
      size: file.stat.size,
      sha256: file.sha256,
      ...(appImage ? { appImage } : {}),
      ...(sparkleSignature ? { sparkleSignature, macBuildNumber: artifact.macBuildNumber } : {})
    });
  }
  const manifest = updatePayloadSchema.parse({
    schemaVersion: 1,
    application: "VapiCore",
    version: plan.version,
    channel: plan.channel,
    issuedAt: plan.issuedAt,
    expiresAt: plan.expiresAt,
    artifacts
  });
  const payload = Buffer.from(JSON.stringify(manifest));
  if (payload.length > UPDATE_PAYLOAD_MAX_BYTES) throw new Error("UPDATE_SIGNING_SIZE_INVALID");
  const publicKey = createPublicKey(key);
  const envelope = Buffer.from(
    JSON.stringify(
      updateEnvelopeSchema.parse({
        schemaVersion: 1,
        keyId: plan.keyId,
        payload: payload.toString("base64"),
        signature: sign(null, Buffer.concat([Buffer.from(UPDATE_SIGNATURE_CONTEXT), payload]), key).toString(
          "base64"
        )
      })
    ) + "\n"
  );
  if (envelope.length > UPDATE_MANIFEST_MAX_BYTES) throw new Error("UPDATE_SIGNING_SIZE_INVALID");
  createUpdateVerifier([{ id: plan.keyId, key: publicKey }])(envelope);
  checkUpdateAbort(signal);
  parents.forEach((verify) => verify());
  files.forEach((file) => file.verify());
  return Object.freeze({
    envelope,
    publicKey: Object.freeze({
      id: plan.keyId,
      publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64")
    }),
    checksums: manifest.artifacts.map((artifact) => `${artifact.sha256}  ${artifact.name}`).join("\n") + "\n",
    verify: () => {
      checkUpdateAbort(signal);
      parents.forEach((verify) => verify());
      files.forEach((file) => file.verify());
    }
  });
}
