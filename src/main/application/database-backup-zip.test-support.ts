import { once } from "node:events";
import type { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { open, type Entry, type ZipFile } from "yauzl";

export async function readBackupZip(filename: string): Promise<Map<string, Buffer>> {
  const zip = await new Promise<ZipFile>((resolve, reject) =>
    open(
      filename,
      { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true },
      (error, value) => (error ? reject(error) : resolve(value))
    )
  );
  const entries = new Map<string, Buffer>();
  try {
    for (let index = 0; index < zip.entryCount; index++) {
      const next = once(zip, "entry");
      zip.readEntry();
      const [entry] = (await next) as [Entry];
      if (entries.has(entry.fileName)) throw new Error("Duplicate entry in backup fixture.");
      const stream = await new Promise<Readable>((resolve, reject) =>
        zip.openReadStream(entry, (error, value) => (error ? reject(error) : resolve(value)))
      );
      entries.set(entry.fileName, await buffer(stream));
    }
    return entries;
  } finally {
    zip.close();
  }
}
