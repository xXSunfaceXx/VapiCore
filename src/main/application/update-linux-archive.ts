import { createHash } from "node:crypto";
import { open, type Entry, type ZipFile } from "yauzl";
import type { Readable } from "node:stream";
import { PORTABLE_LAYOUT_MARKER, portableDirectoryNames } from "../../shared/portable-layout";
import { parsePortableLayout } from "./portable-layout";
import { verifyAppImageHeader } from "./portable-executable";
import { captureInstallFile, checkUpdateAbort } from "./update-install-files";
import { UpdateInstallationError } from "./update-installation";

const unsafe = () => new UpdateInstallationError("UPDATE_INSTALL_TARGET_UNSAFE");

export async function readLinuxPortableArchive(
  filename: string,
  arch: "x64" | "arm64",
  options: { signal?: AbortSignal; writeImage?: (chunk: Buffer) => Promise<void>; verify?: () => void } = {}
) {
  checkUpdateAbort(options.signal);
  const archive = captureInstallFile(filename);
  if (!archive.stat.size || archive.stat.size > 0xfffffffe) throw unsafe();
  const prefix = `VapiCore/${portableDirectoryNames[`linux-${arch}`]}/`;
  let zip: ZipFile | undefined;
  let zipError: unknown;
  const verify = () => {
    checkUpdateAbort(options.signal);
    if (zipError) throw zipError;
    archive.verify();
    options.verify?.();
  };
  const names = new Set<string>();
  let image: { size: number; sha256: string } | undefined;
  try {
    verify();
    zip = await new Promise<ZipFile>((resolve, reject) =>
      open(
        filename,
        { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true },
        (error, value) => (error ? reject(error) : resolve(value))
      )
    );
    zip.on("error", (error) => {
      zipError = error;
    });
    if (zip.entryCount < 3 || zip.entryCount > 5) throw unsafe();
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
      if (names.has(entry.fileName)) throw unsafe();
      names.add(entry.fileName);
      const folder = ["VapiCore/", prefix].includes(entry.fileName);
      const mode = entry.externalFileAttributes >>> 16;
      const kind = mode & 0xf000;
      if (
        entry.generalPurposeBitFlag & 1 ||
        ![0, 8].includes(entry.compressionMethod) ||
        (kind && kind !== (folder ? 0x4000 : 0x8000)) ||
        mode & 0o7000
      )
        throw unsafe();
      if (folder) {
        if (entry.uncompressedSize !== 0) throw unsafe();
        continue;
      }
      if (!entry.fileName.startsWith(prefix)) throw unsafe();
      const name = entry.fileName.slice(prefix.length);
      const isImage = name === "VapiCore.AppImage";
      const limit = isImage
        ? 0xfffffffe
        : name === PORTABLE_LAYOUT_MARKER
          ? 1024
          : name === "LIESMICH-README.txt"
            ? 64 * 1024
            : 0;
      if (!limit || !entry.uncompressedSize || entry.uncompressedSize > limit) throw unsafe();
      const hash = createHash("sha256");
      const buffers: Buffer[] = [];
      const header = Buffer.alloc(64);
      let received = 0;
      const stream = await new Promise<Readable>((resolve, reject) =>
        zip!.openReadStream(entry, (error, value) => (error ? reject(error) : resolve(value)))
      );
      const abort = () => stream.destroy(new Error("UPDATE_CANCELLED"));
      options.signal?.addEventListener("abort", abort, { once: true });
      try {
        for await (const raw of stream) {
          verify();
          const chunk = Buffer.from(raw as Uint8Array);
          if (received + chunk.length > entry.uncompressedSize) throw unsafe();
          if (isImage) {
            if (received < header.length)
              chunk.copy(header, received, 0, Math.min(chunk.length, header.length - received));
            hash.update(chunk);
            await options.writeImage?.(chunk);
          } else if (name === PORTABLE_LAYOUT_MARKER) buffers.push(chunk);
          received += chunk.length;
        }
        verify();
        if (received !== entry.uncompressedSize) throw unsafe();
        if (isImage) {
          if (received < header.length) throw unsafe();
          verifyAppImageHeader(header, arch);
          image = { size: received, sha256: hash.digest("hex") };
        } else if (name === PORTABLE_LAYOUT_MARKER) {
          const marker = parsePortableLayout(JSON.parse(Buffer.concat(buffers).toString("utf8")));
          if (marker.target !== `linux-${arch}`) throw unsafe();
        }
      } finally {
        options.signal?.removeEventListener("abort", abort);
        stream.destroy();
      }
    }
    if (
      !image ||
      !["VapiCore.AppImage", PORTABLE_LAYOUT_MARKER, "LIESMICH-README.txt"].every((name) =>
        names.has(prefix + name)
      )
    )
      throw unsafe();
    verify();
    return Object.freeze(image);
  } finally {
    zip?.close();
  }
}
