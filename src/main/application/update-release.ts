import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createPublicKey } from "node:crypto";
import semver from "semver";
import { z } from "zod";
import { updateSourceSchema } from "./update-source";
import { createUpdateVerifier, UpdateVerificationError } from "./update-verification";
import {
  updateArchitectureSchema,
  updateChannelSchema,
  updatePlatformSchema,
  updateVersionSchema
} from "../../shared/application/update-contract";

export const UPDATE_RELEASE_FILE = "vapicore-update-release.json";
export const LOCAL_LINUX_PACKAGE_FILES = Object.freeze({
  appimage: "vapicore-local-appimage.json",
  tar: "vapicore-local-tar.json",
  flatpak: "vapicore-local-flatpak.json"
});
const diskFs: typeof fs = process.versions.electron ? createRequire(process.execPath)("original-fs") : fs;
const invalid = () => new UpdateVerificationError("UPDATE_NOT_CONFIGURED");
const localLinuxPackageSchema = z.strictObject({
  schemaVersion: z.literal(1),
  application: z.literal("VapiCore"),
  build: z.strictObject({
    version: updateVersionSchema,
    channel: updateChannelSchema,
    platform: z.literal("linux"),
    arch: updateArchitectureSchema,
    format: z.enum(["appimage", "tar", "flatpak"])
  })
});
const releaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  application: z.literal("VapiCore"),
  build: z.strictObject({
    version: updateVersionSchema,
    channel: updateChannelSchema,
    platform: updatePlatformSchema,
    arch: updateArchitectureSchema.or(z.literal("universal")),
    format: z.enum(["appimage", "nsis", "dmg", "tar", "flatpak"]),
    macBuildNumber: z.number().int().positive().max(2147483647).optional()
  }),
  primary: updateSourceSchema.refine((source) => source.provider === "github"),
  mirror: updateSourceSchema.refine((source) => source.provider === "gitlab").optional(),
  keys: z
    .array(
      z.strictObject({
        id: z
          .string()
          .min(1)
          .max(64)
          .regex(/^[a-zA-Z0-9_-]+$/),
        publicKey: z.string().length(60)
      })
    )
    .min(1)
    .max(8)
});

export const captureUpdatePath = (filename: string, kind: "file" | "directory") => {
  if (!path.isAbsolute(filename)) throw invalid();
  const canonical = diskFs.realpathSync(filename);
  const original = diskFs.lstatSync(canonical);
  const matches = (current: fs.Stats) =>
    current.dev === original.dev &&
    current.ino === original.ino &&
    (kind === "directory"
      ? current.isDirectory()
      : current.isFile() &&
        current.size === original.size &&
        current.ctimeMs === original.ctimeMs &&
        current.mtimeMs === original.mtimeMs);
  if (!matches(original)) throw invalid();
  const verify = () => {
    try {
      if (diskFs.realpathSync(filename) !== canonical || !matches(diskFs.lstatSync(canonical)))
        throw invalid();
    } catch {
      throw invalid();
    }
  };
  return Object.freeze({ filename: canonical, matches, verify });
};

export const readUpdateJson = (filename: string, maximumBytes: number) => {
  let handle: number | undefined;
  try {
    const before = diskFs.lstatSync(filename);
    if (!before.isFile() || !before.size || before.size > maximumBytes) throw invalid();
    const captured = captureUpdatePath(filename, "file");
    handle = diskFs.openSync(filename, diskFs.constants.O_RDONLY | (diskFs.constants.O_NOFOLLOW ?? 0));
    if (!captured.matches(diskFs.fstatSync(handle))) throw invalid();
    const buffer = Buffer.alloc(before.size + 1);
    let received = 0;
    while (received < buffer.length) {
      const count = diskFs.readSync(handle, buffer, received, buffer.length - received, received);
      if (!count) break;
      received += count;
    }
    if (received !== before.size || !captured.matches(diskFs.fstatSync(handle))) throw invalid();
    captured.verify();
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, received))
    );
    return { value, verify: captured.verify };
  } catch {
    throw invalid();
  } finally {
    if (handle !== undefined) diskFs.closeSync(handle);
  }
};

export const readUpdateRelease = (resourcesDirectory: string) => {
  const filename = path.join(resourcesDirectory, UPDATE_RELEASE_FILE);
  try {
    if (!path.isAbsolute(resourcesDirectory)) throw invalid();
    if (!diskFs.lstatSync(filename, { throwIfNoEntry: false })) return null;
    const file = readUpdateJson(filename, 16 * 1024);
    const parsed = releaseSchema.parse(file.value);
    if (parsed.build.channel === "stable" && semver.prerelease(parsed.build.version)) throw invalid();
    // Only the local Mac bundle uses this marker. Staging and update targets stay CPU-specific.
    const universal = parsed.build.arch === "universal";
    if (
      universal &&
      (process.platform !== "darwin" ||
        parsed.build.platform !== "darwin" ||
        parsed.build.format !== "dmg" ||
        !parsed.build.macBuildNumber)
    )
      throw invalid();
    const arch = updateArchitectureSchema.parse(universal ? process.arch : parsed.build.arch);
    const keys = Object.freeze(
      parsed.keys.map((entry) => {
        const bytes = Buffer.from(entry.publicKey, "base64");
        if (bytes.length !== 44 || bytes.toString("base64") !== entry.publicKey) throw invalid();
        const key = createPublicKey({ key: bytes, format: "der", type: "spki" });
        if (
          key.type !== "public" ||
          key.asymmetricKeyType !== "ed25519" ||
          !key.export({ format: "der", type: "spki" }).equals(bytes)
        )
          throw invalid();
        return Object.freeze({ id: entry.id, key });
      })
    );
    createUpdateVerifier(keys);
    return Object.freeze({
      build: Object.freeze({ ...parsed.build, arch }),
      primary: Object.freeze(parsed.primary),
      mirror: parsed.mirror ? Object.freeze(parsed.mirror) : undefined,
      keys,
      verify: file.verify
    });
  } catch {
    throw invalid();
  }
};
export type UpdateRelease = NonNullable<ReturnType<typeof readUpdateRelease>>;

export const readLocalLinuxBuild = (
  resourcesDirectory: string,
  format: keyof typeof LOCAL_LINUX_PACKAGE_FILES
) => {
  if (!path.isAbsolute(resourcesDirectory)) throw invalid();
  const filename = path.join(resourcesDirectory, LOCAL_LINUX_PACKAGE_FILES[format]);
  if (!diskFs.lstatSync(filename, { throwIfNoEntry: false })) return null;
  const file = readUpdateJson(filename, 1024);
  const { build } = localLinuxPackageSchema.parse(file.value);
  if (build.format !== format || (build.channel === "stable" && semver.prerelease(build.version)))
    throw invalid();
  return Object.freeze({ build: Object.freeze(build), verify: file.verify });
};
