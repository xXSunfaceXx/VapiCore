import type { UpdateArtifact, UpdateTarget } from "../../shared/application/update-contract";
import { UpdateDownloadError } from "./update-download";
import { UpdateVerificationError } from "./update-verification";
import { UpdateTransportError } from "./update-transport";

export type UpdateInstallSource = Readonly<{
  filename: string;
  version: string;
  target: UpdateTarget;
  artifact: UpdateArtifact;
  envelope: () => Uint8Array;
}>;
export type OwnedUpdateDownload = UpdateInstallSource &
  Readonly<{
    verify: () => Promise<void>;
    discard: () => Promise<void>;
  }>;
export type PreparedUpdateInstaller = Readonly<{
  verify: (signal?: AbortSignal) => Promise<void>;
  activate: (download: OwnedUpdateDownload) => Promise<void>;
  discard: () => Promise<void>;
  finalizeDiscard?: () => Promise<void>;
}>;
export type UpdateInstallerPort = Readonly<{
  canShutdown: () => Promise<boolean>;
  prepare: (source: UpdateInstallSource, signal: AbortSignal) => Promise<PreparedUpdateInstaller>;
}>;
export class UpdateInstallationError extends Error {
  constructor(
    readonly code:
      | "UPDATE_INSTALL_UNSUPPORTED"
      | "UPDATE_INSTALL_BLOCKED"
      | "UPDATE_INSTALL_BUSY"
      | "UPDATE_INSTALL_PREPARE_FAILED"
      | "UPDATE_INSTALL_BACKUP_FAILED"
      | "UPDATE_INSTALL_SHUTDOWN_FAILED"
      | "UPDATE_INSTALL_ACTIVATION_UNCERTAIN"
      | "UPDATE_INSTALL_CLEANUP_FAILED"
      | "UPDATE_INSTALL_TARGET_UNSAFE"
      | "UPDATE_INSTALL_TARGET_BUSY"
      | "UPDATE_INSTALL_STORAGE_FAILED"
      | "UPDATE_INSTALL_REPLACEMENT_FAILED"
      | "UPDATE_INSTALL_RECOVERY_REQUIRED"
  ) {
    super(code);
  }
}

export async function handoffUpdateInstallation(options: {
  installer: UpdateInstallerPort;
  handoff: (
    prepare: (source: UpdateInstallSource, signal: AbortSignal) => Promise<void>
  ) => Promise<OwnedUpdateDownload>;
  backup: () => Promise<void>;
  close: () => Promise<void>;
}) {
  if (
    typeof options.installer?.canShutdown !== "function" ||
    typeof options.installer?.prepare !== "function"
  )
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  let prepared: PreparedUpdateInstaller | undefined;
  let owned: OwnedUpdateDownload | undefined;
  let activating = false;
  const ready = async (signal?: AbortSignal) => {
    if (signal?.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
    if ((await options.installer.canShutdown()) !== true)
      throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
    if (signal?.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
  };
  try {
    await ready();
    owned = await options.handoff(async (source, signal) => {
      prepared = await options.installer.prepare(source, signal);
      if (
        !prepared ||
        typeof prepared.verify !== "function" ||
        typeof prepared.activate !== "function" ||
        typeof prepared.discard !== "function"
      )
        throw new UpdateInstallationError("UPDATE_INSTALL_PREPARE_FAILED");
      await prepared.verify(signal);
      await ready(signal);
      try {
        await options.backup();
      } catch {
        throw new UpdateInstallationError("UPDATE_INSTALL_BACKUP_FAILED");
      }
      await ready(signal);
      await prepared.verify(signal);
    });
    await ready();
    try {
      await options.close();
    } catch {
      throw new UpdateInstallationError("UPDATE_INSTALL_SHUTDOWN_FAILED");
    }
    await owned.verify();
    await prepared!.verify();
    activating = true;
    await prepared!.activate(owned);
    return Object.freeze({ phase: "handed-off" as const, version: owned.version });
  } catch (error) {
    if (activating) throw new UpdateInstallationError("UPDATE_INSTALL_ACTIVATION_UNCERTAIN");
    let cleanupFailed = false;
    if (prepared) {
      try {
        if (typeof prepared.discard !== "function") throw new Error("Invalid cleanup port.");
        await prepared.discard();
      } catch {
        cleanupFailed = true;
      }
    }
    if (owned) {
      try {
        await owned.discard();
      } catch {
        cleanupFailed = true;
      }
    }
    if (!cleanupFailed && prepared?.finalizeDiscard) {
      try {
        await prepared.finalizeDiscard();
      } catch {
        cleanupFailed = true;
      }
    }
    if (cleanupFailed) throw new UpdateInstallationError("UPDATE_INSTALL_CLEANUP_FAILED");
    if (
      error instanceof UpdateInstallationError ||
      error instanceof UpdateDownloadError ||
      error instanceof UpdateVerificationError ||
      error instanceof UpdateTransportError
    )
      throw error;
    throw new UpdateInstallationError("UPDATE_INSTALL_PREPARE_FAILED");
  }
}
