import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { finished, pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import { databaseFileNameSchema } from "../shared/application/database-file-contract";
import { translateCatalog } from "../shared/application/translation-catalog";
import { normalizeBundledLanguage } from "../shared/language";
import { FACTOR_SUFFIX, type FactorManifest } from "./database-factor/crypto";

const destinationRevision = (filename: string) => {
  const stat = fs.lstatSync(filename, { bigint: true, throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1n) throw new Error("Unsafe ZIP destination.");
  return [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(":");
};
const identity = (stat: fs.BigIntStats) => `${stat.dev}:${stat.ino}`;

const directoryIdentity = (directory: string) => {
  const stat = fs.lstatSync(directory, { bigint: true });
  if (!stat.isDirectory()) throw new Error("ZIP directory changed.");
  return identity(stat);
};

type ArchiveContents = {
  databaseName: string;
  language: string;
  encrypted: boolean;
  manifest: FactorManifest | null;
};

function restoreInstructions({ databaseName, language, encrypted, manifest }: ArchiveContents) {
  const locale = normalizeBundledLanguage(language);
  const values = {
    database: databaseName,
    companion: databaseName + FACTOR_SUFFIX,
    choose: translateCatalog("database-import", locale, "choose")
  };
  const keys = [
    "zipGuideTitle",
    "zipGuideExtract",
    ...(manifest ? ["zipGuideCompanion"] : []),
    "zipGuideSetup",
    "zipGuideChoose",
    ...(encrypted ? ["zipGuidePassword"] : []),
    ...(manifest ? ["zipGuideKey"] : []),
    "zipGuideStorage"
  ];
  const sections = keys.map((key) => translateCatalog("backups", locale, key, values));
  return Buffer.from(sections.join("\r\n\r\n") + "\r\n", "utf8");
}

async function writeArchive(output: fs.WriteStream, snapshot: string, contents: ArchiveContents) {
  const { databaseName, encrypted, manifest } = contents;
  const zip = new ZipFile();
  const input = fs.createReadStream(snapshot);
  const inputClosed = finished(input, { cleanup: true }).catch(() => undefined);
  const fail = (error: Error) => zip.outputStream.destroy(error);
  zip.on("error", fail);
  input.on("error", fail);
  const writing = pipeline(zip.outputStream, output);
  try {
    zip.addReadStream(input, databaseName, { mode: 0o100600, compress: !encrypted });
    if (manifest)
      zip.addBuffer(Buffer.from(JSON.stringify(manifest) + "\n"), databaseName + FACTOR_SUFFIX, {
        mode: 0o100600
      });
    zip.addBuffer(restoreInstructions(contents), "README.txt", { mode: 0o100600 });
    zip.end();
    await writing;
  } finally {
    zip.outputStream.destroy();
    input.destroy();
    await writing.catch(() => undefined);
    await inputClosed;
  }
}

export async function exportDatabaseZip(
  options: ArchiveContents & {
    destination: string;
    directory: string;
    createSnapshot: (filename: string) => Promise<void>;
    verifySource: () => void;
  }
) {
  const { destination, directory, databaseName } = options;
  databaseFileNameSchema.parse(databaseName);
  if (!path.isAbsolute(destination) || path.extname(destination).toLowerCase() !== ".zip")
    throw new Error("Invalid ZIP destination.");
  const parent = await fs.promises.realpath(path.dirname(destination));
  const parentId = directoryIdentity(parent);
  const target = path.join(parent, path.basename(destination));
  const translations = path.join(await fs.promises.realpath(directory), "translations");
  if (parent === translations || parent.startsWith(translations + path.sep))
    throw new Error("ZIP cannot be saved inside the translation store.");
  const original = destinationRevision(target);
  // The document portal allows a temporary sibling file and a rename onto the granted name.
  const temporary = path.join(parent, `.vapicore-${randomUUID()}.tmp`);
  const staging = await fs.promises.mkdtemp(path.join(directory, ".database-export-"));
  const stagingId = directoryIdentity(staging);
  const snapshot = path.join(staging, databaseName);
  const discardSnapshot = async () => {
    if (directoryIdentity(staging) !== stagingId) throw new Error("ZIP snapshot directory changed.");
    for (const suffix of ["", "-shm", "-wal", "-journal"]) {
      await fs.promises.rm(snapshot + suffix, { force: true });
    }
    await fs.promises.rmdir(staging);
  };
  let temporaryId: string | null = null;
  const ownTemporary = () => {
    if (!temporaryId || directoryIdentity(parent) !== parentId) return false;
    const stat = fs.lstatSync(temporary, { bigint: true, throwIfNoEntry: false });
    return stat?.isFile() && stat.nlink === 1n && identity(stat) === temporaryId;
  };
  try {
    await options.createSnapshot(snapshot);
    if (directoryIdentity(parent) !== parentId) throw new Error("ZIP destination directory changed.");
    const handle = await fs.promises.open(temporary, "wx", 0o600);
    try {
      temporaryId = identity(await handle.stat({ bigint: true }));
      await writeArchive(handle.createWriteStream({ flush: true }), snapshot, options);
    } finally {
      await handle.close();
    }
    options.verifySource();
    if (!ownTemporary() || destinationRevision(target) !== original)
      throw new Error("ZIP destination changed.");
    await fs.promises.rename(temporary, target);
    temporaryId = null;
  } finally {
    try {
      if (ownTemporary()) await fs.promises.unlink(temporary);
    } finally {
      await discardSnapshot();
    }
  }
}
