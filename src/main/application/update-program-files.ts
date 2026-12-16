import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { captureUpdatePath } from "./update-release";
import { checkUpdateAbort, watchInstallParents } from "./update-install-files";
import { UpdateInstallationError } from "./update-installation";
import type { UpdateProgramFile } from "./update-program-plan";

export const programFs: typeof fs = process.versions.electron
  ? createRequire(process.execPath)("original-fs")
  : fs;
export const unsafeProgram = () => new UpdateInstallationError("UPDATE_INSTALL_TARGET_UNSAFE");

export async function programFile(filename: string, name = path.basename(filename), signal?: AbortSignal) {
  checkUpdateAbort(signal);
  const captured = captureUpdatePath(filename, "file");
  const stat = programFs.lstatSync(filename);
  if (captured.filename !== filename || !stat.isFile() || stat.nlink !== 1 || stat.size > 0xfffffffe)
    throw unsafeProgram();
  const parents = watchInstallParents(path.dirname(filename));
  const handle = await programFs.promises.open(
    filename,
    programFs.constants.O_RDONLY | (programFs.constants.O_NOFOLLOW ?? 0)
  );
  try {
    const opened = await handle.stat();
    if (!captured.matches(opened) || opened.nlink !== 1) throw unsafeProgram();
    const digest = createHash("sha256");
    const buffer = Buffer.alloc(64 * 1024);
    let offset = 0;
    while (offset < stat.size) {
      checkUpdateAbort(signal);
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, stat.size - offset), offset);
      if (!bytesRead) throw unsafeProgram();
      digest.update(buffer.subarray(0, bytesRead));
      offset += bytesRead;
    }
    const verify = () => {
      parents();
      captured.verify();
      if (programFs.lstatSync(filename).nlink !== 1) throw unsafeProgram();
    };
    checkUpdateAbort(signal);
    verify();
    if (!captured.matches(await handle.stat())) throw unsafeProgram();
    return {
      value: { name: name.split(path.sep).join("/"), size: stat.size, sha256: digest.digest("hex") },
      verify,
      stat
    };
  } finally {
    await handle.close();
  }
}

export async function copyProgramFile(source: string, destination: string, signal?: AbortSignal) {
  const original = await programFile(source, path.basename(destination), signal);
  const parents = watchInstallParents(path.dirname(destination));
  parents();
  await programFs.promises.copyFile(source, destination, programFs.constants.COPYFILE_EXCL);
  parents();
  original.verify();
  const copy = await programFile(destination, path.basename(destination), signal);
  if (JSON.stringify(copy.value) !== JSON.stringify(original.value)) throw unsafeProgram();
  const handle = await programFs.promises.open(destination, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  copy.verify();
  return copy;
}

export async function verifyProgramFile(filename: string, expected: UpdateProgramFile, signal?: AbortSignal) {
  const actual = await programFile(filename, expected.name, signal);
  if (actual.value.size !== expected.size || actual.value.sha256 !== expected.sha256) throw unsafeProgram();
  return actual;
}

export async function removeProgramTree(
  directory: string,
  files: readonly UpdateProgramFile[],
  verify: () => void
) {
  verify();
  if (!programFs.lstatSync(directory, { throwIfNoEntry: false })) return;
  const root = captureUpdatePath(directory, "directory");
  if (root.filename !== directory) throw unsafeProgram();
  const expected = new Map(files.map((file) => [file.name, file]));
  const directories: string[] = [];
  const visit = async (current: string) => {
    verify();
    root.verify();
    for (const name of programFs.readdirSync(current)) {
      const filename = path.join(current, name);
      const stat = programFs.lstatSync(filename);
      if (stat.isSymbolicLink()) throw unsafeProgram();
      if (stat.isDirectory()) {
        await visit(filename);
        directories.push(filename);
      } else {
        const relative = path.relative(directory, filename).split(path.sep).join("/");
        const entry = expected.get(relative);
        if (!entry) throw unsafeProgram();
        const file = await verifyProgramFile(filename, entry);
        verify();
        root.verify();
        file.verify();
        await programFs.promises.unlink(filename);
      }
    }
  };
  await visit(directory);
  for (const child of directories) {
    verify();
    root.verify();
    await programFs.promises.rmdir(child);
  }
  verify();
  root.verify();
  await programFs.promises.rmdir(directory);
}
