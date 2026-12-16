import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { FileHandle } from "node:fs/promises";
import type { UpdateManifest, UpdateTarget } from "../../shared/application/update-contract";
import { setPrivateHandleMode } from "../private-permissions";
import { selectUpdateArtifact, verifyUpdateArtifact, UpdateVerificationError } from "./update-verification";
import { UpdateTransportError, type UpdateTransport } from "./update-transport";

export class UpdateDownloadError extends Error {
  constructor(readonly code: "UPDATE_STORAGE_FAILED" | "UPDATE_STAGING_CHANGED" | "UPDATE_CLEANUP_FAILED") {
    super(code);
  }
}

export type UpdateStagingGuard = Readonly<{
  prepare: (signal: AbortSignal) => Promise<void>;
  verify: () => Promise<void>;
}>;

export async function downloadUpdate(options: {
  transport: UpdateTransport;
  manifest: UpdateManifest;
  target: UpdateTarget;
  stagingDirectory: string;
  stagingGuard?: UpdateStagingGuard;
  signal: AbortSignal;
  onProgress?: (progress: Readonly<{ receivedBytes: number; totalBytes: number }>) => void;
  onVerifying?: () => void;
}) {
  const { transport, manifest, signal } = options;
  const target = Object.freeze({ ...options.target });
  const artifact = selectUpdateArtifact(manifest, target);
  if (!artifact) throw new UpdateTransportError("UPDATE_NOT_APPLICABLE");
  const guard = () => transport.assertAllowed(signal);
  guard();
  let handle: FileHandle | undefined;
  let filename: string | undefined;
  let original: fs.Stats | undefined;
  let directory: string | undefined;
  let parent: fs.Stats | undefined;
  let closed: fs.Stats | undefined;
  const checkParent = async () => {
    await options.stagingGuard?.verify();
    const current = await fs.promises.lstat(directory!);
    if (!current.isDirectory() || current.dev !== parent!.dev || current.ino !== parent!.ino)
      throw new UpdateDownloadError("UPDATE_STAGING_CHANGED");
  };
  const checkFile = async () => {
    await checkParent();
    const current = await fs.promises.lstat(filename!);
    if (
      !current.isFile() ||
      current.nlink !== 1 ||
      current.dev !== original!.dev ||
      current.ino !== original!.ino ||
      (closed &&
        (current.size !== closed.size ||
          current.ctimeMs !== closed.ctimeMs ||
          current.mtimeMs !== closed.mtimeMs))
    )
      throw new UpdateDownloadError("UPDATE_STAGING_CHANGED");
  };
  let removed = false;
  const discard = async () => {
    if (!filename || !original || removed) return;
    try {
      await checkFile();
      await fs.promises.unlink(filename);
      removed = true;
    } catch {
      throw new UpdateDownloadError("UPDATE_CLEANUP_FAILED");
    }
  };
  try {
    await options.stagingGuard?.prepare(signal);
    guard();
    await options.stagingGuard?.verify();
    if (!(await fs.promises.lstat(options.stagingDirectory)).isDirectory())
      throw new UpdateDownloadError("UPDATE_STAGING_CHANGED");
    directory = await fs.promises.realpath(options.stagingDirectory);
    parent = await fs.promises.lstat(directory);
    await checkParent();
    guard();
    filename = path.join(directory, `.vapicore-update-${randomUUID()}.partial`);
    handle = await fs.promises.open(filename, "wx", 0o600);
    original = await handle.stat();
    await setPrivateHandleMode(handle, filename);
    let receivedBytes = 0;
    guard();
    options.onProgress?.(Object.freeze({ receivedBytes, totalBytes: artifact.size }));
    await transport.streamArtifact(manifest, target, signal, async (chunk) => {
      await checkFile();
      for (let offset = 0; offset < chunk.byteLength; ) {
        guard();
        const { bytesWritten } = await handle!.write(
          chunk,
          offset,
          Math.min(64 * 1024, chunk.byteLength - offset),
          receivedBytes
        );
        if (!bytesWritten) throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
        offset += bytesWritten;
        receivedBytes += bytesWritten;
      }
      guard();
      options.onProgress?.(Object.freeze({ receivedBytes, totalBytes: artifact.size }));
    });
    await handle.sync();
    closed = await handle.stat();
    await handle.close();
    handle = undefined;
    guard();
    await checkFile();
    options.onVerifying?.();
    guard();
    const verified = await verifyUpdateArtifact(filename, artifact, signal);
    await checkFile();
    guard();
    const verify = async (verificationSignal?: AbortSignal) => {
      try {
        if (removed) throw new UpdateDownloadError("UPDATE_STAGING_CHANGED");
        await checkFile();
        await verifyUpdateArtifact(filename!, artifact, verificationSignal);
        await checkFile();
      } catch (error) {
        if (error instanceof UpdateDownloadError || error instanceof UpdateVerificationError) throw error;
        if (verificationSignal?.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
        throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
      }
    };
    return Object.freeze({ filename, artifact, ...verified, verify, discard });
  } catch (error) {
    if (handle) {
      try {
        try {
          closed = await handle.stat();
        } finally {
          await handle.close();
        }
      } catch {
        throw new UpdateDownloadError("UPDATE_CLEANUP_FAILED");
      }
    }
    await discard();
    if (
      error instanceof UpdateTransportError ||
      error instanceof UpdateVerificationError ||
      error instanceof UpdateDownloadError
    )
      throw error;
    if (signal.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
    throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
  }
}
