import fs from "node:fs";
import type { FileHandle } from "node:fs/promises";

const unsupportedCodes = new Set(["ENOTSUP", "EOPNOTSUPP"]);
const linuxFatTypes = new Set([0x4d44, 0x2011bab0]);

const permissionCode = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;
const needsFilesystemCheck = (error: unknown) =>
  process.platform === "linux" && permissionCode(error) === "EPERM";

const unsafeTarget = () =>
  Object.assign(new Error("Private file target changed or is unsafe."), { code: "EPERM" });

const checkTarget = (stat: fs.Stats, mode: number) => {
  if (!((mode === 0o700 && stat.isDirectory()) || (mode === 0o600 && stat.isFile() && stat.nlink === 1)))
    throw unsafeTarget();
};

const checkIdentity = (previous: fs.Stats, current: fs.Stats, mode: number) => {
  checkTarget(current, mode);
  if (current.dev !== previous.dev || current.ino !== previous.ino) throw unsafeTarget();
};

const requiredAccess = (mode: number) =>
  fs.constants.R_OK | fs.constants.W_OK | (mode === 0o700 ? fs.constants.X_OK : 0);

export const setPrivateModeSync = (filename: string, mode: number) => {
  if (process.platform === "win32") return;
  const original = fs.lstatSync(filename);
  checkTarget(original, mode);
  try {
    fs.chmodSync(filename, mode);
  } catch (error) {
    const unsupported = unsupportedCodes.has(permissionCode(error) ?? "");
    if (!unsupported && !(needsFilesystemCheck(error) && linuxFatTypes.has(fs.statfsSync(filename).type)))
      throw error;
    fs.accessSync(filename, requiredAccess(mode));
    checkIdentity(original, fs.lstatSync(filename), mode);
  }
};

const applyPrivateMode = async (filename: string, mode: number, handle?: FileHandle) => {
  if (process.platform === "win32") return;
  const original = handle ? await handle.stat() : await fs.promises.lstat(filename);
  checkTarget(original, mode);
  if (handle) checkIdentity(original, await fs.promises.lstat(filename), mode);
  try {
    if (handle) await handle.chmod(mode);
    else await fs.promises.chmod(filename, mode);
  } catch (error) {
    const unsupported = unsupportedCodes.has(permissionCode(error) ?? "");
    if (
      !unsupported &&
      !(needsFilesystemCheck(error) && linuxFatTypes.has((await fs.promises.statfs(filename)).type))
    )
      throw error;
    await fs.promises.access(filename, requiredAccess(mode));
    checkIdentity(original, await fs.promises.lstat(filename), mode);
    if (handle) checkIdentity(original, await handle.stat(), mode);
  }
};

export const setPrivateMode = (filename: string, mode: number) => applyPrivateMode(filename, mode);

export const setPrivateHandleMode = (handle: FileHandle, filename: string) =>
  applyPrivateMode(filename, 0o600, handle);
