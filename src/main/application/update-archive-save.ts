import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { type downloadUpdate, UpdateDownloadError } from "./update-download";
import { captureInstallFile, syncInstallFile, watchInstallParents } from "./update-install-files";
import { verifyUpdateArtifact, UpdateVerificationError } from "./update-verification";
import { UpdateTransportError } from "./update-transport";

// Keep the verified download private until the complete copy on the chosen volume is valid.
export async function saveUpdateArchive(
  file: Awaited<ReturnType<typeof downloadUpdate>>,
  pick: ((name: string) => Promise<string | null>) | undefined,
  signal: AbortSignal,
  verify: () => void
) {
  verify();
  if (!pick) throw new UpdateVerificationError("UPDATE_NOT_CONFIGURED");
  // A late native dialog response must never write after cancellation or profile change.
  const destination = await Promise.race([
    pick(file.artifact.name).catch(() => {
      throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
    }),
    once(signal, "abort").then(() => null)
  ]);
  verify();
  if (destination === null) return false;
  const directory = path.dirname(destination);
  const temporary = path.join(directory, `.vapicore-${randomUUID()}.partial`);
  let owned: fs.Stats | undefined;
  try {
    if (
      file.artifact.platform !== "linux" ||
      file.artifact.format !== "tar" ||
      !path.isAbsolute(destination) ||
      path.normalize(destination) !== destination ||
      !destination.toLowerCase().endsWith(".tar.gz") ||
      directory === path.dirname(file.filename)
    )
      throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
    const parents = watchInstallParents(directory);
    const previous = fs.lstatSync(destination, { throwIfNoEntry: false })
      ? captureInstallFile(destination)
      : null;
    const source = captureInstallFile(file.filename);
    const input = await fs.promises.open(file.filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      verify();
      parents();
      source.verify();
      const output = await fs.promises.open(temporary, "wx", 0o600);
      try {
        owned = await output.stat();
        await pipeline(input.createReadStream({ end: file.artifact.size - 1 }), output.createWriteStream(), {
          signal
        });
      } finally {
        await output.close();
      }
    } finally {
      await input.close();
    }
    const copy = captureInstallFile(temporary);
    if (owned.dev !== copy.stat.dev || owned.ino !== copy.stat.ino)
      throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
    await syncInstallFile(copy);
    await verifyUpdateArtifact(temporary, file.artifact, signal);
    verify();
    parents();
    source.verify();
    copy.verify();
    if (previous) previous.verify();
    else if (fs.lstatSync(destination, { throwIfNoEntry: false }))
      throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
    fs.renameSync(temporary, destination);
    return true;
  } catch (error) {
    if (owned) {
      try {
        const remaining = fs.lstatSync(temporary);
        if (remaining.dev !== owned.dev || remaining.ino !== owned.ino || !remaining.isFile())
          throw new UpdateDownloadError("UPDATE_CLEANUP_FAILED");
        fs.unlinkSync(temporary);
      } catch {
        throw new UpdateDownloadError("UPDATE_CLEANUP_FAILED");
      }
    }
    if (error instanceof UpdateVerificationError || error instanceof UpdateTransportError) throw error;
    throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
  }
}
