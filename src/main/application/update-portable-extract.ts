import path from "node:path";
import { open, type Entry, type ZipFile as Zip } from "yauzl";
import type { Readable } from "node:stream";
import {
  portableDirectoryNames,
  PORTABLE_LAYOUT_MARKER,
  type PortableTarget
} from "../../shared/portable-layout";
import { captureUpdatePath, readUpdateJson } from "./update-release";
import { parsePortableLayout } from "./portable-layout";
import { portableProgramFiles } from "./portable-package";
import { verifyPortableExecutable } from "./portable-executable";
import { checkUpdateAbort, watchInstallParents } from "./update-install-files";
import { programFs as fs, programFile, unsafeProgram } from "./update-program-files";
import { windowsUpdateFileSchema, type WindowsUpdateFile } from "./update-windows-plan";

export async function extractPortableUpdate(
  filename: string,
  directory: string,
  target: PortableTarget,
  signal: AbortSignal
) {
  const archive = await programFile(filename, path.basename(filename), signal);
  const verifyParents = watchInstallParents(path.dirname(directory));
  verifyParents();
  await fs.promises.mkdir(directory, { mode: 0o700 });
  const root = captureUpdatePath(directory, "directory");
  const created = new Map<string, { dev: number; ino: number }>();
  const directories: string[] = [];
  let zip: Zip | undefined;
  let zipError: unknown;
  const verify = () => {
    checkUpdateAbort(signal);
    if (zipError) throw zipError;
    verifyParents();
    root.verify();
    archive.verify();
  };
  try {
    zip = await new Promise<Zip>((resolve, reject) =>
      open(
        filename,
        { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true },
        (error, value) => (error ? reject(error) : resolve(value))
      )
    );
    zip.on("error", (error) => {
      zipError = error;
    });
    if (!zip.entryCount || zip.entryCount >= 65535) throw unsafeProgram();
    const prefix = `VapiCore/${portableDirectoryNames[target]}/`;
    const names = new Set<string>();
    let total = 0;
    for (;;) {
      verify();
      const entry = await new Promise<Entry | null>((resolve, reject) => {
        const cleanup = () => {
          zip!.off("entry", onEntry);
          zip!.off("end", onEnd);
          zip!.off("error", onError);
        };
        const onEntry = (value: Entry) => {
          cleanup();
          resolve(value);
        };
        const onEnd = () => {
          cleanup();
          resolve(null);
        };
        const onError = (error: Error) => {
          cleanup();
          reject(error);
        };
        zip!.once("entry", onEntry);
        zip!.once("end", onEnd);
        zip!.once("error", onError);
        zip!.readEntry();
      });
      if (!entry) break;
      verify();
      if (entry.generalPurposeBitFlag & 1 || ![0, 8].includes(entry.compressionMethod)) throw unsafeProgram();
      const kind = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (kind && kind !== 0x8000 && kind !== 0x4000) throw unsafeProgram();
      const folder = entry.fileName.endsWith("/");
      if (kind && kind !== (folder ? 0x4000 : 0x8000)) throw unsafeProgram();
      if (folder && ["VapiCore/", prefix].includes(entry.fileName)) continue;
      if (!entry.fileName.startsWith(prefix)) throw unsafeProgram();
      const name = entry.fileName.slice(prefix.length).replace(/\/$/, "");
      windowsUpdateFileSchema.parse({ name, size: entry.uncompressedSize, sha256: "0".repeat(64) });
      const key = name.normalize("NFC").toLowerCase();
      if (names.has(key)) throw unsafeProgram();
      names.add(key);
      const destination = path.join(directory, ...name.split("/"));
      let parent = directory;
      for (const part of name.split("/").slice(0, folder ? undefined : -1)) {
        parent = path.join(parent, part);
        verify();
        const previous = fs.lstatSync(parent, { throwIfNoEntry: false });
        if (previous) {
          if (!previous.isDirectory() || fs.realpathSync(parent) !== parent) throw unsafeProgram();
        } else {
          await fs.promises.mkdir(parent, { mode: 0o700 });
          directories.push(parent);
        }
      }
      if (folder) {
        if (entry.uncompressedSize !== 0) throw unsafeProgram();
        continue;
      }
      total += entry.uncompressedSize;
      if (total > 16 * 1024 ** 3) throw unsafeProgram();
      const output = await fs.promises.open(destination, "wx", 0o600);
      created.set(destination, await output.stat());
      let stream: Readable | undefined;
      const abort = () => stream?.destroy(new Error("UPDATE_CANCELLED"));
      try {
        stream = await new Promise<Readable>((resolve, reject) =>
          zip!.openReadStream(entry, (error, value) => (error ? reject(error) : resolve(value)))
        );
        signal.addEventListener("abort", abort, { once: true });
        let bytes = 0;
        for await (const raw of stream) {
          verify();
          const chunk = Buffer.from(raw as Uint8Array);
          if (bytes + chunk.length > entry.uncompressedSize) throw unsafeProgram();
          let offset = 0;
          while (offset < chunk.length) {
            const result = await output.write(chunk, offset, chunk.length - offset);
            if (!result.bytesWritten) throw unsafeProgram();
            offset += result.bytesWritten;
          }
          bytes += chunk.length;
        }
        if (bytes !== entry.uncompressedSize) throw unsafeProgram();
        await output.sync();
        verify();
      } finally {
        signal.removeEventListener("abort", abort);
        stream?.destroy();
        await output.close();
      }
    }
    const marker = parsePortableLayout(
      readUpdateJson(path.join(directory, PORTABLE_LAYOUT_MARKER), 1024).value
    );
    if (marker.target !== target) throw unsafeProgram();
    verifyPortableExecutable(path.join(directory, "VapiCore.exe"), target);
    const files: WindowsUpdateFile[] = [];
    for (const name of portableProgramFiles(directory)) {
      verify();
      files.push((await programFile(path.join(directory, name), name, signal)).value);
    }
    if (!files.some((file) => file.name === "resources/app.asar")) throw unsafeProgram();
    verify();
    return files;
  } catch (error) {
    for (const [file, identity] of created) {
      verifyParents();
      root.verify();
      const current = fs.lstatSync(file);
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        current.dev !== identity.dev ||
        current.ino !== identity.ino
      )
        throw unsafeProgram();
      await fs.promises.unlink(file);
    }
    for (const child of directories.reverse()) {
      verifyParents();
      root.verify();
      await fs.promises.rmdir(child);
    }
    verifyParents();
    root.verify();
    await fs.promises.rmdir(directory);
    throw error;
  } finally {
    zip?.close();
  }
}
