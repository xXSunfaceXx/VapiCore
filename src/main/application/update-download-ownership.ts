import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  preparedAppImageSchema,
  readAppImageReceipt,
  verifyAppImageReceipt
} from "./update-appimage-receipt";
import {
  appImageWorkDirectory,
  captureInstallFile,
  hashInstallFile,
  syncUpdateDirectory,
  watchInstallParents,
  writeInstallReceipt
} from "./update-install-files";
import { readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";
import { UpdateInstallationError, type UpdateInstallSource } from "./update-installation";
import type { UpdateStagingGuard } from "./update-download";

const receiptSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal("vapicore-download-owner"),
  prepared: preparedAppImageSchema,
  source: z.strictObject({
    name: z.string().regex(/^\.vapicore-update-[a-f0-9-]{36}\.partial$/),
    dev: z.string().regex(/^\d+$/),
    ino: z.string().regex(/^\d+$/),
    mtime: z.number().finite(),
    ctime: z.number().finite()
  })
});
const recovery = () => new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");

export function createDownloadOwnership(options: {
  input: UpdateRuntimeInput;
  directory: string;
  stagingGuard?: UpdateStagingGuard;
}) {
  const directory = options.directory;
  if (!path.isAbsolute(directory) || path.normalize(directory) !== directory) throw recovery();
  const filename = path.join(directory, ".vapicore-update-owner.json");
  let verifyParents: (() => void) | undefined;
  const parents = () => {
    verifyParents ??= watchInstallParents(directory);
    verifyParents();
  };
  const exists = () => {
    if (!fs.lstatSync(directory, { throwIfNoEntry: false })) return false;
    parents();
    return Boolean(fs.lstatSync(filename, { throwIfNoEntry: false }));
  };
  const read = async (verifyLease: () => void) => {
    verifyLease();
    if (!exists()) return null;
    const receipt = readAppImageReceipt(filename, receiptSchema);
    const release = readUpdateRelease(options.input.resourcesDirectory);
    if (!release) throw recovery();
    const runtime = resolveRuntimeUpdateTarget(options.input, release);
    const program = fs.realpathSync(options.input.environment.APPIMAGE!);
    const artifact = verifyAppImageReceipt(receipt.value.prepared, program, runtime.target, release);
    const expected =
      runtime.target.currentVersion === receipt.value.prepared.toVersion
        ? receipt.value.prepared.next
        : receipt.value.prepared.previous;
    const actual = await hashInstallFile(program, 8 * 1024 ** 3);
    if (actual.sha256 !== expected.sha256 || actual.stat.size !== expected.size) throw recovery();
    const verify = async () => {
      verifyLease();
      parents();
      runtime.verify();
      actual.verify();
      receipt.file.verify();
      verifyLease();
      parents();
      receipt.file.verify();
    };
    const source = path.join(directory, receipt.value.source.name);
    await verify();
    let sourceFile: Awaited<ReturnType<typeof hashInstallFile>> | null = null;
    if (fs.lstatSync(source, { throwIfNoEntry: false })) {
      const identity = fs.lstatSync(source, { bigint: true });
      sourceFile = await hashInstallFile(source, 8 * 1024 ** 3);
      const value = receipt.value;
      if (
        identity.dev.toString() !== value.source.dev ||
        identity.ino.toString() !== value.source.ino ||
        sourceFile.stat.mtimeMs !== value.source.mtime ||
        sourceFile.stat.ctimeMs !== value.source.ctime ||
        sourceFile.sha256 !== artifact.sha256 ||
        sourceFile.stat.size !== artifact.size
      )
        throw recovery();
      sourceFile.verify();
    }
    await verify();
    return { receipt, source, sourceFile, verify };
  };
  return {
    exists,
    validate: async (verifyLease: () => void) => {
      await read(verifyLease);
    },
    async prepare(source: UpdateInstallSource, verifyLease: () => void) {
      verifyLease();
      parents();
      await options.stagingGuard?.verify();
      if (
        exists() ||
        path.dirname(source.filename) !== directory ||
        fs.realpathSync(source.filename) !== source.filename
      )
        throw recovery();
      const original = captureInstallFile(source.filename);
      const identity = fs.lstatSync(source.filename, { bigint: true });
      const program = fs.realpathSync(options.input.environment.APPIMAGE!);
      const prepared = readAppImageReceipt(
        path.join(appImageWorkDirectory(program), "prepared.json"),
        preparedAppImageSchema
      );
      if (
        prepared.value.envelope !== Buffer.from(source.envelope()).toString("base64") ||
        prepared.value.next.sha256 !== (source.artifact.appImage ?? source.artifact).sha256 ||
        prepared.value.toVersion !== source.version
      )
        throw recovery();
      const value = receiptSchema.parse({
        schemaVersion: 1,
        kind: "vapicore-download-owner",
        prepared: prepared.value,
        source: {
          name: path.basename(source.filename),
          dev: identity.dev.toString(),
          ino: identity.ino.toString(),
          mtime: original.stat.mtimeMs,
          ctime: original.stat.ctimeMs
        }
      });
      const check = () => {
        verifyLease();
        parents();
        original.verify();
        prepared.file.verify();
      };
      check();
      const file = await writeInstallReceipt(filename, value, check);
      await syncUpdateDirectory(directory);
      file.verify();
      return async () => {
        verifyLease();
        parents();
        file.verify();
        await fs.promises.unlink(filename);
        await syncUpdateDirectory(directory);
      };
    },
    async cleanup(verifyLease: () => void) {
      const owned = await read(verifyLease);
      if (!owned) return;
      await owned.verify();
      if (owned.sourceFile) {
        await owned.verify();
        owned.sourceFile.verify();
        await fs.promises.unlink(owned.source);
        await syncUpdateDirectory(directory);
      }
      await owned.verify();
      await fs.promises.unlink(filename);
      await syncUpdateDirectory(directory);
    }
  };
}
