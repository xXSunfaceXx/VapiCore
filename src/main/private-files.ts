import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setPrivateModeSync, setOpenSqliteModeSync } from "./private-permissions";

export const PRIVATE_DIRECTORY_MODE = 0o700;
export const PRIVATE_FILE_MODE = 0o600;

export const writePrivateFileAtomic = async (targetPath: string, data: Buffer | string) => {
  const directory = path.dirname(targetPath);
  await fs.promises.mkdir(directory, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
  const temporaryPath = path.join(directory, `.${path.basename(targetPath)}.tmp-${randomUUID()}`);
  let created = false;
  try {
    const handle = await fs.promises.open(temporaryPath, "wx", PRIVATE_FILE_MODE);
    created = true;
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.promises.rename(temporaryPath, targetPath);
  } catch (error) {
    if (created) {
      try {
        await fs.promises.rm(temporaryPath, { force: true });
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "Private file publication and cleanup both failed.");
      }
    }
    throw error;
  }
};

export const ensurePrivateDirectorySync = (directoryPath: string) => {
  fs.mkdirSync(directoryPath, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
  setPrivateModeSync(directoryPath, PRIVATE_DIRECTORY_MODE);
};

export const hardenPrivateFileSync = (filePath: string) => {
  if (!fs.existsSync(filePath)) return;
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile()) return;
  setPrivateModeSync(filePath, PRIVATE_FILE_MODE);
};

export const hardenSqliteFilesSync = (databasePath: string) => {
  ensurePrivateDirectorySync(path.dirname(databasePath));
  for (const filePath of [databasePath, `${databasePath}-wal`, `${databasePath}-shm`]) {
    if (fs.lstatSync(filePath, { throwIfNoEntry: false })) setOpenSqliteModeSync(filePath);
  }
};
