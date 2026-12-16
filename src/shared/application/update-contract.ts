import semver from "semver";
import { z } from "zod";

export const UPDATE_MANIFEST_MAX_BYTES = 128 * 1024;
export const UPDATE_PAYLOAD_MAX_BYTES = 64 * 1024;
export const UPDATE_SIGNATURE_CONTEXT = "VapiCore update manifest v1\0";
export const updateVersionSchema = z
  .string()
  .max(80)
  .refine((value) => {
    const parsed = semver.parse(value);
    return (
      parsed !== null && parsed.version + (parsed.build.length ? "+" + parsed.build.join(".") : "") === value
    );
  });
export const updateChannelSchema = z.enum(["stable", "beta"]);
export const updatePlatformSchema = z.enum(["linux", "win32", "darwin"]);
export const updateArchitectureSchema = z.enum(["x64", "arm64"]);
export const updateFormatSchema = z.enum(["appimage", "portable-zip", "nsis", "dmg", "tar", "flatpak"]);
const formats = {
  linux: ["appimage", "portable-zip", "tar", "flatpak"],
  win32: ["nsis", "portable-zip"],
  darwin: ["dmg"]
};
const extensions = {
  appimage: ".AppImage",
  "portable-zip": ".zip",
  nsis: ".exe",
  dmg: ".dmg",
  tar: ".tar.gz",
  flatpak: ".flatpak"
};
export const updateArtifactSchema = z
  .object({
    platform: updatePlatformSchema,
    arch: updateArchitectureSchema,
    format: updateFormatSchema,
    name: z
      .string()
      .min(10)
      .max(180)
      .regex(/^VapiCore-[a-zA-Z0-9._+-]+$/),
    size: z
      .number()
      .int()
      .positive()
      .max(8 * 1024 ** 3),
    sha256: z
      .string()
      .length(64)
      .regex(/^[a-f0-9]+$/),
    sparkleSignature: z
      .string()
      .regex(/^[A-Za-z0-9+/]{86}==$/)
      .optional(),
    macBuildNumber: z.number().int().positive().max(2147483647).optional(),
    appImage: z
      .strictObject({
        size: z.number().int().min(64).max(0xfffffffe),
        sha256: z.string().regex(/^[a-f0-9]{64}$/)
      })
      .optional()
  })
  .strict()
  .refine(
    (artifact) =>
      formats[artifact.platform].includes(artifact.format) &&
      artifact.name.endsWith(extensions[artifact.format]) &&
      (artifact.format !== "portable-zip" || artifact.size <= 0xfffffffe) &&
      (!artifact.appImage || (artifact.platform === "linux" && artifact.format === "portable-zip")) &&
      ((!artifact.sparkleSignature && !artifact.macBuildNumber) ||
        (artifact.platform === "darwin" &&
          artifact.format === "dmg" &&
          artifact.size <= 0xfffffffe &&
          Boolean(artifact.sparkleSignature && artifact.macBuildNumber)))
  );
export const updatePayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    application: z.literal("VapiCore"),
    version: updateVersionSchema,
    channel: updateChannelSchema,
    issuedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    artifacts: z.array(updateArtifactSchema).min(1).max(32)
  })
  .strict()
  .refine((payload) => {
    if (payload.channel === "stable" && semver.prerelease(payload.version)) return false;
    if (Date.parse(payload.expiresAt) <= Date.parse(payload.issuedAt)) return false;
    const targets = new Set();
    const names = new Set();
    for (const artifact of payload.artifacts) {
      const target = `${artifact.platform}/${artifact.arch}/${artifact.format}`;
      const name = artifact.name.toLowerCase();
      if (targets.has(target) || names.has(name)) return false;
      targets.add(target);
      names.add(name);
    }
    return true;
  });
export const updateEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(1),
    keyId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/),
    payload: z
      .string()
      .min(4)
      .max(4 * Math.ceil(UPDATE_PAYLOAD_MAX_BYTES / 3)),
    signature: z.string().length(88)
  })
  .strict();
export const updateTargetSchema = z
  .object({
    currentVersion: updateVersionSchema,
    channel: updateChannelSchema,
    platform: updatePlatformSchema,
    arch: updateArchitectureSchema,
    format: updateFormatSchema
  })
  .strict();
export type UpdateArtifact = Readonly<z.infer<typeof updateArtifactSchema>>;
export type UpdateManifest = Readonly<
  Omit<z.infer<typeof updatePayloadSchema>, "artifacts"> & { artifacts: readonly UpdateArtifact[] }
>;
export type UpdateTarget = z.infer<typeof updateTargetSchema>;
