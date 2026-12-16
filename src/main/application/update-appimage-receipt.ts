import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import { z } from "zod";
import {
  UPDATE_MANIFEST_MAX_BYTES,
  updateTargetSchema,
  updateVersionSchema,
  type UpdateTarget
} from "../../shared/application/update-contract";
import { readUpdateJson, type UpdateRelease } from "./update-release";
import { createUpdateReceiptVerifier } from "./update-verification";
import { captureInstallFile } from "./update-install-files";
import { UpdateInstallationError } from "./update-installation";

export const appImageMaximumSize = 8 * 1024 ** 3;
const digestSchema = z.strictObject({
  size: z.number().int().positive().max(appImageMaximumSize),
  sha256: z.string().regex(/^[a-f0-9]{64}$/)
});
export const preparedAppImageSchema = z.strictObject({
  schemaVersion: z.literal(1),
  application: z.literal("VapiCore"),
  kind: z.literal("appimage"),
  phase: z.literal("prepared"),
  name: z
    .string()
    .min(1)
    .max(255)
    .refine(
      (name) =>
        path.basename(name) === name &&
        name !== "." &&
        name !== ".." &&
        ![...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
    ),
  fromVersion: updateVersionSchema,
  toVersion: updateVersionSchema,
  target: updateTargetSchema,
  previous: digestSchema.extend({ mode: z.number().int().min(0).max(0o777) }),
  next: digestSchema,
  envelope: z
    .string()
    .min(4)
    .max(4 * Math.ceil(UPDATE_MANIFEST_MAX_BYTES / 3))
});
export const completedAppImageSchema = z.strictObject({
  schemaVersion: z.literal(1),
  application: z.literal("VapiCore"),
  kind: z.literal("appimage-completion"),
  outcome: z.enum(["confirmed", "discarded"]),
  prepared: preparedAppImageSchema
});
export const appImagePhaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  phase: z.enum(["published", "rolled-back"]),
  directorySynced: z.boolean()
});
export type PreparedAppImageReceipt = z.infer<typeof preparedAppImageSchema>;
export const appImageRecoveryError = () => new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");

export function readAppImageReceipt<T>(filename: string, schema: z.ZodType<T>) {
  const file = captureInstallFile(filename);
  const json = readUpdateJson(filename, 192 * 1024);
  const value = schema.parse(json.value);
  file.verify();
  json.verify();
  return { file, value };
}

export function verifyAppImageReceipt(
  receipt: PreparedAppImageReceipt,
  filename: string,
  target: UpdateTarget,
  release: UpdateRelease
) {
  const envelope = Buffer.from(receipt.envelope, "base64");
  if (envelope.toString("base64") !== receipt.envelope) throw appImageRecoveryError();
  const manifest = createUpdateReceiptVerifier(release.keys)(envelope);
  const artifact = manifest.artifacts.find(
    (entry) => entry.platform === "linux" && entry.arch === target.arch && entry.format === target.format
  );
  const payload = target.format === "portable-zip" ? artifact?.appImage : artifact;
  if (
    receipt.name !== path.basename(filename) ||
    receipt.target.platform !== "linux" ||
    !["appimage", "portable-zip"].includes(target.format) ||
    receipt.target.format !== target.format ||
    target.platform !== "linux" ||
    receipt.target.arch !== target.arch ||
    receipt.target.currentVersion !== receipt.fromVersion ||
    !semver.gt(receipt.toVersion, receipt.fromVersion) ||
    manifest.version !== receipt.toVersion ||
    (receipt.target.channel === "stable" && manifest.channel !== "stable") ||
    !artifact ||
    !payload ||
    payload.sha256 !== receipt.next.sha256 ||
    payload.size !== receipt.next.size ||
    (target.currentVersion === receipt.fromVersion && target.channel !== receipt.target.channel) ||
    (target.currentVersion === receipt.toVersion && target.channel !== manifest.channel) ||
    ![receipt.fromVersion, receipt.toVersion].includes(target.currentVersion)
  )
    throw appImageRecoveryError();
  return artifact;
}

export const appImageWorkspaceFiles = [
  "candidate.AppImage",
  "rollback.AppImage",
  "previous.AppImage",
  "published.json",
  "rolled-back.json",
  "prepared.json"
] as const;

export async function listAppImageWorkspace(directory: string) {
  const names = new Set<string>();
  const handle = await fs.promises.opendir(directory);
  for await (const entry of handle) {
    if (
      names.size >= appImageWorkspaceFiles.length ||
      !appImageWorkspaceFiles.some((name) => name === entry.name)
    )
      throw appImageRecoveryError();
    names.add(entry.name);
  }
  return names;
}
