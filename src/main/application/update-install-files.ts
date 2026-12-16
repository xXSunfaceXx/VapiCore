import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";
import { setPrivateMode } from "../private-permissions";
import { captureUpdatePath } from "./update-release";
import { UpdateInstallationError } from "./update-installation";
import { UpdateTransportError } from "./update-transport";

const unsafe = () => new UpdateInstallationError("UPDATE_INSTALL_TARGET_UNSAFE");
export const checkUpdateAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
};
export const sameUpdateFile = (before: fs.Stats, after: fs.Stats, renamed = false) =>
  after.isFile() &&
  after.nlink === 1 &&
  before.dev === after.dev &&
  before.ino === after.ino &&
  before.size === after.size &&
  before.mode === after.mode &&
  before.mtimeMs === after.mtimeMs &&
  (renamed || before.ctimeMs === after.ctimeMs);

export const captureInstallFile = (filename: string) => {
  const captured = captureUpdatePath(filename, "file");
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.nlink !== 1 || captured.filename !== filename) throw unsafe();
  const verify = () => {
    captured.verify();
    if (!sameUpdateFile(stat, fs.lstatSync(filename))) throw unsafe();
  };
  return Object.freeze({ filename, stat, verify });
};

export async function hashInstallFile(filename: string, maximum: number, signal?: AbortSignal) {
  checkUpdateAbort(signal);
  const original = captureInstallFile(filename);
  if (!original.stat.size || original.stat.size > maximum) throw unsafe();
  const handle = await fs.promises.open(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    if (!sameUpdateFile(original.stat, await handle.stat())) throw unsafe();
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(64 * 1024);
    let offset = 0;
    while (offset < original.stat.size) {
      checkUpdateAbort(signal);
      const { bytesRead } = await handle.read(
        buffer,
        0,
        Math.min(buffer.length, original.stat.size - offset),
        offset
      );
      if (!bytesRead) throw unsafe();
      hash.update(buffer.subarray(0, bytesRead));
      offset += bytesRead;
    }
    checkUpdateAbort(signal);
    if (!sameUpdateFile(original.stat, await handle.stat())) throw unsafe();
    original.verify();
    return { ...original, sha256: hash.digest("hex") };
  } finally {
    await handle.close();
  }
}

export async function syncUpdateDirectory(directory: string) {
  const handle = await fs.promises.open(
    directory,
    fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW
  );
  try {
    try {
      await handle.sync();
      return true;
    } catch (error) {
      if (["EINVAL", "ENOTSUP", "EOPNOTSUPP"].includes((error as NodeJS.ErrnoException)?.code ?? ""))
        return false;
      throw error;
    }
  } finally {
    await handle.close();
  }
}

export async function syncInstallFile(file: ReturnType<typeof captureInstallFile>) {
  file.verify();
  const handle = await fs.promises.open(file.filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    if (!sameUpdateFile(file.stat, await handle.stat())) throw unsafe();
    await handle.sync();
    file.verify();
    if (!sameUpdateFile(file.stat, await handle.stat())) throw unsafe();
  } finally {
    await handle.close();
  }
}

export function watchInstallParents(directory: string) {
  const ancestors: ReturnType<typeof captureUpdatePath>[] = [];
  let current = directory;
  while (true) {
    const captured = captureUpdatePath(current, "directory");
    if (captured.filename !== current) throw unsafe();
    ancestors.push(captured);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return () => {
    for (const ancestor of ancestors) ancestor.verify();
  };
}

export function appImageWorkDirectory(filename: string) {
  return path.join(
    path.dirname(filename),
    `.vapicore-update-${createHash("sha256").update(path.basename(filename)).digest("hex")}`
  );
}

export const appImageCompletionFile = (filename: string) =>
  appImageWorkDirectory(filename) + ".completed.json";

export async function writeInstallReceipt(filename: string, value: unknown, verify: () => void) {
  const data = Buffer.from(JSON.stringify(value));
  if (!data.length || data.length > 192 * 1024) throw unsafe();
  verify();
  const handle = await fs.promises.open(filename, "wx", 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
    verify();
    const captured = captureInstallFile(filename);
    if (!sameUpdateFile(captured.stat, await handle.stat())) throw unsafe();
    return captured;
  } finally {
    await handle.close();
  }
}

export async function createInstallWorkspace(filename: string, verifyAccess?: () => void) {
  const directory = appImageWorkDirectory(filename);
  const parent = path.dirname(directory);
  const verifyParents = watchInstallParents(parent);
  verifyAccess?.();
  verifyParents();
  const verifyNoCompletion = () => {
    if (fs.lstatSync(appImageCompletionFile(filename), { throwIfNoEntry: false }))
      throw new UpdateInstallationError("UPDATE_INSTALL_TARGET_BUSY");
  };
  verifyNoCompletion();
  try {
    await fs.promises.mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "EEXIST")
      throw new UpdateInstallationError("UPDATE_INSTALL_TARGET_BUSY");
    throw new UpdateInstallationError("UPDATE_INSTALL_STORAGE_FAILED");
  }
  const identity = captureUpdatePath(directory, "directory");
  const files = new Map<string, fs.Stats>();
  const verify = () => {
    verifyAccess?.();
    verifyParents();
    identity.verify();
    verifyNoCompletion();
  };
  const discard = async () => {
    try {
      verify();
      for (const [file, stat] of files) {
        verify();
        if (!sameUpdateFile(stat, await fs.promises.lstat(file))) throw unsafe();
        await fs.promises.unlink(file);
        files.delete(file);
      }
      verify();
      await fs.promises.rmdir(directory);
    } catch {
      throw new UpdateInstallationError("UPDATE_INSTALL_CLEANUP_FAILED");
    }
  };
  try {
    verify();
    await setPrivateMode(directory, 0o700);
    verify();
    await fs.promises.access(directory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    await syncUpdateDirectory(parent);
  } catch (error) {
    await discard();
    throw error;
  }
  const create = async (name: string, mode: number, write: (handle: FileHandle) => Promise<void>) => {
    if (!/^[a-z-]+\.(AppImage|json)$/.test(name)) throw unsafe();
    verify();
    const file = path.join(directory, name);
    const handle = await fs.promises.open(file, "wx", mode);
    let original: fs.Stats | undefined;
    try {
      original = await handle.stat();
      files.set(file, original);
      verify();
      await write(handle);
      verify();
      await handle.sync();
    } finally {
      try {
        const latest = await handle.stat();
        if (original && original.dev === latest.dev && original.ino === latest.ino) files.set(file, latest);
      } finally {
        await handle.close();
      }
    }
    verify();
    const snapshot = captureInstallFile(file);
    if (!sameUpdateFile(files.get(file)!, snapshot.stat)) throw unsafe();
    return snapshot;
  };
  return Object.freeze({
    directory,
    verify,
    discard,
    stream: create,
    write: (name: string, value: unknown) => {
      const data = Buffer.from(JSON.stringify(value));
      if (data.length > 192 * 1024) throw unsafe();
      return create(name, 0o600, (handle) => handle.writeFile(data));
    },
    copy: async (name: string, source: string, maximum: number, mode: number, signal?: AbortSignal) => {
      checkUpdateAbort(signal);
      const original = captureInstallFile(source);
      if (!original.stat.size || original.stat.size > maximum) throw unsafe();
      const input = await fs.promises.open(source, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      try {
        if (!sameUpdateFile(original.stat, await input.stat())) throw unsafe();
        const copied = await create(name, mode, async (output) => {
          const buffer = Buffer.alloc(64 * 1024);
          let offset = 0;
          while (offset < original.stat.size) {
            checkUpdateAbort(signal);
            verify();
            const { bytesRead } = await input.read(
              buffer,
              0,
              Math.min(buffer.length, original.stat.size - offset),
              offset
            );
            if (!bytesRead) throw unsafe();
            let written = 0;
            while (written < bytesRead) {
              checkUpdateAbort(signal);
              verify();
              const { bytesWritten } = await output.write(
                buffer,
                written,
                bytesRead - written,
                offset + written
              );
              if (!bytesWritten) throw unsafe();
              written += bytesWritten;
            }
            offset += bytesRead;
          }
          checkUpdateAbort(signal);
          original.verify();
          if (!sameUpdateFile(original.stat, await input.stat())) throw unsafe();
        });
        original.verify();
        return copied;
      } finally {
        await input.close();
      }
    }
  });
}
