import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import yazl from "yazl";
import semver from "semver";
import { verifyFidoRuntime } from "./database-fido-runtime.mjs";

const archiveLimit = 0xfffffffe;
const isInside = (parent, child) => {
  const relative = path.relative(parent, child);
  return (
    !relative || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
};
const sameFile = (expected, actual) =>
  actual.isFile() &&
  actual.nlink === 1 &&
  expected.dev === actual.dev &&
  expected.ino === actual.ino &&
  expected.size === actual.size &&
  expected.mtimeMs === actual.mtimeMs &&
  expected.ctimeMs === actual.ctimeMs;

export async function writePortableArchive(stage, destination, signal) {
  signal?.throwIfAborted();
  if (!stage.entries.length || stage.entries.length >= 65535)
    throw new Error("Portable archive has an unsupported file count.");
  const zip = new yazl.ZipFile();
  const active = new Set();
  const closing = [];
  const hash = createHash("sha256");
  let bytes = 0;
  let failed = false;
  const failure = (error) => {
    if (failed) return;
    failed = true;
    zip.errored = true;
    for (const stream of active) stream.destroy(error);
    zip.outputStream.destroy(error);
  };
  zip.on("error", failure);
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > archiveLimit) return callback(new Error("Portable ZIP exceeds the FAT32 file limit."));
      hash.update(chunk);
      callback(null, chunk);
    }
  });
  const output = fs.createWriteStream(destination, { flags: "wx", mode: 0o644, flush: true });
  const writing = pipeline(zip.outputStream, counter, output, { signal });
  const names = new Set();
  try {
    for (const entry of stage.entries) {
      if (
        typeof entry.path !== "string" ||
        !/^VapiCore\/(?:Linux|Windows)-(?:x64|arm64)\/.+/.test(entry.path) ||
        entry.path.split("/").some((part) => !part || part === "." || part === "..") ||
        /[\\:]/.test(entry.path) ||
        Array.from(entry.path).some((character) => character.charCodeAt(0) < 32) ||
        names.has(entry.path)
      )
        throw new Error("Unsafe portable archive entry.");
      names.add(entry.path);
      const filename = path.join(stage.directory, entry.path);
      zip.addReadStreamLazy(
        entry.path,
        {
          mode: entry.mode,
          size: entry.stat.size,
          mtime: new Date("2000-01-01T00:00:00Z"),
          compress: !entry.path.endsWith(".AppImage"),
          forceDosTimestamp: false
        },
        (ready) => {
          let handle;
          try {
            signal?.throwIfAborted();
            if (zip.errored) throw new Error("Portable archive was interrupted.");
            if (fs.realpathSync(filename) !== filename || !sameFile(entry.stat, fs.lstatSync(filename)))
              throw new Error("Portable staging changed before archiving.");
            handle = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
            if (!sameFile(entry.stat, fs.fstatSync(handle)))
              throw new Error("Portable staging changed while opening.");
            const stream = fs.createReadStream(filename, { fd: handle, autoClose: true });
            handle = undefined;
            active.add(stream);
            stream.on("error", (error) => zip.emit("error", error));
            closing.push(new Promise((resolve) => stream.once("close", resolve)));
            stream.once("close", () => active.delete(stream));
            stream.once("end", () => {
              try {
                if (fs.realpathSync(filename) !== filename || !sameFile(entry.stat, fs.lstatSync(filename)))
                  throw new Error("Portable staging changed while archiving.");
              } catch (error) {
                zip.emit("error", error);
              }
            });
            ready(null, stream);
          } catch (error) {
            if (handle !== undefined) fs.closeSync(handle);
            ready(error);
          }
        }
      );
    }
    zip.end();
    await writing;
    await Promise.all(closing);
    signal?.throwIfAborted();
    return { bytes, sha256: hash.digest("hex") };
  } catch (error) {
    failure(error);
    await writing.catch(() => undefined);
    await Promise.all(closing);
    throw error;
  }
}

export async function createPortablePackage(options, stagePortablePackage) {
  const { version, target, signal } = options;
  const parsed = typeof version === "string" && version.length <= 80 ? semver.parse(version) : null;
  if (!parsed || parsed.version + (parsed.build.length ? "+" + parsed.build.join(".") : "") !== version)
    throw new Error("Supply the explicit release version, for example 0.2.0-beta.1.");
  if (!["linux-x64", "linux-arm64", "win32-x64", "win32-arm64"].includes(target))
    throw new Error("Unsupported portable target.");
  signal?.throwIfAborted();
  const source = fs.realpathSync(options.source);
  const destination = path.resolve(options.destination);
  const output = path.join(fs.realpathSync(path.dirname(destination)), path.basename(destination));
  if (isInside(source, output) || isInside(output, source))
    throw new Error("Source and package output must be separate.");
  fs.mkdirSync(output, { mode: 0o700 });
  const identity = fs.lstatSync(output);
  try {
    const stage = stagePortablePackage({
      source: options.source,
      target,
      destination: path.join(output, ".staging")
    });
    if (target.startsWith("win32-")) {
      verifyFidoRuntime(
        path.join(stage.programDirectory, "resources/app.asar.unpacked/dist/security"),
        { platform: "win32", arch: target.slice("win32-".length) },
        true
      );
    }
    const name = `VapiCore-${version}-${target}-portable.zip`;
    const archive = path.join(output, name);
    const partial = archive + ".partial";
    const result = await writePortableArchive(stage, partial, signal);
    signal?.throwIfAborted();
    fs.copyFileSync(partial, archive, fs.constants.COPYFILE_EXCL);
    const handle = fs.openSync(archive, "r+");
    try {
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    const verification = createHash("sha256");
    for await (const chunk of fs.createReadStream(archive, { signal })) verification.update(chunk);
    if (verification.digest("hex") !== result.sha256) throw new Error("Portable archive read-back failed.");
    const checksum = archive + ".sha256";
    fs.writeFileSync(checksum, `${result.sha256}  ${name}\n`, { flag: "wx", mode: 0o644, flush: true });
    fs.rmSync(partial);
    fs.rmSync(stage.directory, { recursive: true });
    return { ...result, archive, checksum, fileCount: stage.fileCount, version, target };
  } catch (error) {
    const current = fs.lstatSync(output, { throwIfNoEntry: false });
    if (current?.isDirectory() && current.dev === identity.dev && current.ino === identity.ino)
      fs.rmSync(output, { recursive: true });
    throw error;
  }
}
