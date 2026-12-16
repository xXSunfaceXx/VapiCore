import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { writePrivateFileAtomic } from "../private-files";
import { runFileRenameTransaction } from "../file-rename-transaction";
import {
  DEFAULT_DATABASE_FILENAME,
  databaseFileNameSchema,
  type DatabaseFileRename,
  type DatabaseFileFault
} from "../../shared/application/database-file-contract";
export const DATABASE_PATH_CONFIG = "vapicore.paths.json";
export const DATABASE_RENAME_PENDING = "vapicore.rename-pending.json";
const configSchema = z.object({ version: z.literal(1), dbFileName: databaseFileNameSchema }).strict();
const suffixes = ["", "-wal", "-shm", ".enc", ".security.json", ".access.json"] as const;
export class DatabaseFileError extends Error {
  constructor(readonly code: DatabaseFileFault) {
    super(code);
  }
}
const fail = (code: DatabaseFileFault) => new DatabaseFileError(code);
const regular = (filename: string, required = false) => {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat && !required) return;
  if (!stat?.isFile() || stat.nlink !== 1) throw fail("DB_FILE_UNSAFE");
  return stat;
};
const readConfigBytes = (directory: string) => {
  const filename = path.join(directory, DATABASE_PATH_CONFIG),
    stat = regular(filename);
  if (!stat) return null;
  if (stat.size > 4096) throw fail("DB_FILE_UNSAFE");
  return fs.readFileSync(filename);
};
const sameBytes = (left: Buffer | null, right: Buffer | null) =>
  left === null ? right === null : right !== null && left.equals(right);
const configBytes = (directory: string) => {
  if (fs.lstatSync(path.join(directory, DATABASE_RENAME_PENDING), { throwIfNoEntry: false }))
    throw fail("DB_FILE_RECOVERY");
  return readConfigBytes(directory);
};
const configName = (bytes: Buffer | null) => {
  try {
    return bytes
      ? configSchema.parse(JSON.parse(bytes.toString("utf8"))).dbFileName
      : DEFAULT_DATABASE_FILENAME;
  } catch {
    throw fail("DB_FILE_UNSAFE");
  }
};
export const readDatabaseFileName = (directory: string) => configName(configBytes(directory));
export const writeDatabaseFileName = async (directory: string, name: string) => {
  const config = configSchema.parse({ version: 1, dbFileName: name });
  regular(path.join(directory, DATABASE_PATH_CONFIG));
  await writePrivateFileAtomic(path.join(directory, DATABASE_PATH_CONFIG), JSON.stringify(config));
};
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const createDatabaseFileManager = (directory: string) => {
  let saved = configBytes(directory),
    name = configName(saved);
  const receipts = new Map<
    string,
    { ownerId: number; command: DatabaseFileRename; result: ReturnType<typeof snapshot> }
  >();
  const verify = () => {
    const current = configBytes(directory);
    if ((saved === null) !== (current === null) || (saved && current && !saved.equals(current)))
      throw fail("DB_FILE_CHANGED");
  };
  const reload = () => {
    saved = configBytes(directory);
    name = configName(saved);
  };
  const snapshot = () => {
    verify();
    const stat = regular(path.join(directory, name), true)!;
    return { name, revision: digest(JSON.stringify([name, saved?.toString("utf8"), stat.dev, stat.ino])) };
  };
  const assertTarget = (next: string) => {
    const targets = new Set(suffixes.map((suffix) => (next + suffix).toLowerCase()));
    if (fs.readdirSync(directory).some((entry) => targets.has(entry.toLowerCase())))
      throw fail("DB_FILE_CONFLICT");
  };
  return {
    name: () => name,
    verify,
    reload,
    snapshot,
    rename: async (
      ownerId: number,
      command: DatabaseFileRename,
      ports: { close: () => void; open: () => Promise<void> }
    ) => {
      verify();
      const receipt = receipts.get(command.operationId);
      if (receipt) {
        if (receipt.ownerId !== ownerId || JSON.stringify(receipt.command) !== JSON.stringify(command))
          throw fail("DB_FILE_CHANGED");
        return receipt.result;
      }
      if (receipts.size >= 1000) throw fail("DB_FILE_FAILED");
      if (snapshot().revision !== command.expectedRevision) throw fail("DB_FILE_CHANGED");
      if (command.name === name) {
        const result = snapshot();
        receipts.set(command.operationId, { ownerId, command, result });
        return result;
      }
      assertTarget(command.name);
      const identities = new Map(
        suffixes.map((suffix) => [suffix, regular(path.join(directory, name + suffix), suffix === "")])
      );
      const previous = name,
        previousBytes = saved;
      const marker = path.join(directory, DATABASE_RENAME_PENDING);
      await writePrivateFileAtomic(
        marker,
        JSON.stringify({ version: 1, from: previous, to: command.name, operationId: command.operationId })
      );
      let settled = false;
      let written: Buffer | null = null;
      try {
        ports.close();
        for (const suffix of suffixes) {
          const stat = regular(path.join(directory, previous + suffix), suffix === ""),
            expected = identities.get(suffix);
          if (stat && (!expected || stat.dev !== expected.dev || stat.ino !== expected.ino))
            throw fail("DB_FILE_CHANGED");
        }
        assertTarget(command.name);
        const files = suffixes
          .filter((suffix) => regular(path.join(directory, previous + suffix), suffix === ""))
          .map((suffix) => ({
            from: path.join(directory, previous + suffix),
            to: path.join(directory, command.name + suffix)
          }));
        await runFileRenameTransaction({
          files,
          beforeRollback: ports.close,
          commit: async () => {
            if (!sameBytes(readConfigBytes(directory), previousBytes)) throw fail("DB_FILE_CHANGED");
            await writeDatabaseFileName(directory, command.name);
            written = Buffer.from(JSON.stringify({ version: 1, dbFileName: command.name }));
            name = command.name;
            await ports.open();
            settled = true;
          },
          recover: async () => {
            const current = readConfigBytes(directory);
            if (!sameBytes(current, previousBytes) && !(written && sameBytes(current, written)))
              throw fail("DB_FILE_CHANGED");
            if (previousBytes)
              await writePrivateFileAtomic(path.join(directory, DATABASE_PATH_CONFIG), previousBytes);
            else if (regular(path.join(directory, DATABASE_PATH_CONFIG)))
              fs.unlinkSync(path.join(directory, DATABASE_PATH_CONFIG));
            name = previous;
            await ports.open();
            settled = true;
          }
        });
      } catch (error) {
        if (!settled) throw fail("DB_FILE_RECOVERY");
        throw error;
      } finally {
        if (settled) {
          fs.unlinkSync(marker);
          reload();
        }
      }
      const result = snapshot();
      receipts.set(command.operationId, { ownerId, command, result });
      return result;
    }
  };
};
