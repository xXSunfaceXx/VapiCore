import fs from "node:fs";
import path from "node:path";
import { readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";
import { createUpdateVerifier, selectUpdateArtifact, verifyUpdateArtifact } from "./update-verification";
import { verifyPortableExecutable } from "./portable-executable";
import { readLinuxPortableArchive } from "./update-linux-archive";
import {
  UpdateInstallationError,
  type UpdateInstallerPort,
  type UpdateInstallSource
} from "./update-installation";
import {
  captureInstallFile,
  createInstallWorkspace,
  hashInstallFile,
  sameUpdateFile,
  syncUpdateDirectory,
  watchInstallParents,
  checkUpdateAbort
} from "./update-install-files";

const maximumImageSize = 8 * 1024 ** 3;
const unsafe = () => new UpdateInstallationError("UPDATE_INSTALL_TARGET_UNSAFE");

export function createAppImageInstaller(options: {
  input: UpdateRuntimeInput;
  canShutdown: UpdateInstallerPort["canShutdown"];
  restart: (filename: string) => Promise<void>;
  verifyLease: () => void;
}): UpdateInstallerPort {
  const input = Object.freeze({
    ...options.input,
    environment: Object.freeze({ ...options.input.environment })
  });
  const canShutdown = options.canShutdown;
  const restart = options.restart;
  const verifyLease = options.verifyLease;
  if (
    process.platform !== "linux" ||
    input.platform !== "linux" ||
    typeof canShutdown !== "function" ||
    typeof restart !== "function" ||
    typeof verifyLease !== "function"
  )
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  return Object.freeze({
    canShutdown: async () => {
      verifyLease();
      const ready = await canShutdown();
      verifyLease();
      return ready;
    },
    async prepare(source: UpdateInstallSource, signal: AbortSignal) {
      checkUpdateAbort(signal);
      verifyLease();
      const release = readUpdateRelease(input.resourcesDirectory);
      if (!release) throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
      const runtime = resolveRuntimeUpdateTarget(input, release);
      if (!["appimage", "portable-zip"].includes(runtime.target.format))
        throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
      if (JSON.stringify(runtime.target) !== JSON.stringify(source.target)) throw unsafe();
      const filename = fs.realpathSync(input.environment.APPIMAGE!);
      const original = captureInstallFile(filename);
      const observeParents = watchInstallParents(path.dirname(filename));
      const verifyParents = () => {
        verifyLease();
        observeParents();
      };
      if (
        original.stat.mode & 0o7000 ||
        !original.stat.size ||
        original.stat.size > maximumImageSize ||
        source.filename === filename
      )
        throw unsafe();
      await fs.promises.access(filename, fs.constants.R_OK | fs.constants.X_OK);
      await fs.promises.access(
        path.dirname(filename),
        fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK
      );
      runtime.verify();
      verifyParents();
      const signed = Buffer.from(source.envelope());
      const verifyManifest = createUpdateVerifier(release.keys);
      const artifact = () => {
        const manifest = verifyManifest(signed);
        const selected = selectUpdateArtifact(manifest, runtime.target);
        if (
          !selected ||
          manifest.version !== source.version ||
          JSON.stringify(selected) !== JSON.stringify(source.artifact)
        )
          throw unsafe();
        return selected;
      };
      const portable = runtime.target.format === "portable-zip";
      const payload = portable ? artifact().appImage : artifact();
      if (!payload) throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
      const verifyPayload = async (target: string, abort?: AbortSignal) => {
        artifact();
        const file = await hashInstallFile(target, payload.size, abort);
        if (file.stat.size !== payload.size || file.sha256 !== payload.sha256) throw unsafe();
        verifyPortableExecutable(target, `linux-${runtime.target.arch}`);
      };
      await verifyUpdateArtifact(source.filename, artifact(), signal);
      if (!portable) verifyPortableExecutable(source.filename, `linux-${runtime.target.arch}`);
      checkUpdateAbort(signal);
      const workspace = await createInstallWorkspace(filename, verifyLease);
      let started = false;
      let activationRequested = false;
      let discarded = false;
      try {
        const before = await hashInstallFile(filename, maximumImageSize, signal);
        original.verify();
        const previous = await workspace.copy("previous.AppImage", filename, maximumImageSize, 0o600, signal);
        const oldCopy = await hashInstallFile(previous.filename, maximumImageSize, signal);
        if (before.sha256 !== oldCopy.sha256) throw unsafe();
        const mode = original.stat.mode & 0o755;
        const candidate = portable
          ? await workspace.stream("candidate.AppImage", mode, async (output) => {
              const extracted = await readLinuxPortableArchive(source.filename, runtime.target.arch, {
                signal,
                verify: () => {
                  verifyParents();
                  workspace.verify();
                },
                writeImage: async (chunk) => {
                  let offset = 0;
                  while (offset < chunk.length) {
                    checkUpdateAbort(signal);
                    const written = await output.write(chunk, offset, chunk.length - offset);
                    if (!written.bytesWritten) throw unsafe();
                    offset += written.bytesWritten;
                  }
                }
              });
              if (extracted.sha256 !== payload.sha256 || extracted.size !== payload.size) throw unsafe();
              await verifyUpdateArtifact(source.filename, artifact(), signal);
            })
          : await workspace.copy("candidate.AppImage", source.filename, payload.size, mode, signal);
        await verifyPayload(candidate.filename, signal);
        await fs.promises.access(candidate.filename, fs.constants.R_OK | fs.constants.X_OK);
        const journal = await workspace.write("prepared.json", {
          schemaVersion: 1,
          application: "VapiCore",
          kind: "appimage",
          phase: "prepared",
          name: path.basename(filename),
          fromVersion: runtime.target.currentVersion,
          toVersion: source.version,
          target: runtime.target,
          previous: { size: before.stat.size, sha256: before.sha256, mode: original.stat.mode & 0o777 },
          next: { size: payload.size, sha256: payload.sha256 },
          envelope: signed.toString("base64")
        });
        await syncUpdateDirectory(workspace.directory);
        await syncUpdateDirectory(path.dirname(filename));
        const verify = async (abort?: AbortSignal) => {
          if (started || discarded) throw new UpdateInstallationError("UPDATE_INSTALL_TARGET_BUSY");
          checkUpdateAbort(abort);
          runtime.verify();
          original.verify();
          verifyParents();
          workspace.verify();
          journal.verify();
          previous.verify();
          candidate.verify();
          await verifyPayload(candidate.filename, abort);
          if ((await hashInstallFile(previous.filename, maximumImageSize, abort)).sha256 !== before.sha256)
            throw unsafe();
          await fs.promises.access(candidate.filename, fs.constants.R_OK | fs.constants.X_OK);
          checkUpdateAbort(abort);
          runtime.verify();
          original.verify();
          workspace.verify();
          journal.verify();
        };
        await verify(signal);
        return Object.freeze({
          verify,
          discard: async () => {
            if (discarded) return;
            if (started || activationRequested)
              throw new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
            await workspace.discard();
            discarded = true;
          },
          activate: async (owned) => {
            if (activationRequested || started || discarded)
              throw new UpdateInstallationError("UPDATE_INSTALL_TARGET_BUSY");
            if (
              owned.filename !== source.filename ||
              owned.version !== source.version ||
              !Buffer.from(owned.envelope()).equals(signed)
            )
              throw unsafe();
            activationRequested = true;
            await owned.verify();
            await verify();
            started = true;
            let published: ReturnType<typeof captureInstallFile> | undefined;
            try {
              workspace.verify();
              original.verify();
              candidate.verify();
              previous.verify();
              journal.verify();
              await fs.promises.rename(candidate.filename, filename);
              const current = captureInstallFile(filename);
              if (!sameUpdateFile(candidate.stat, current.stat, true)) throw unsafe();
              published = current;
              await verifyPayload(filename);
              await fs.promises.access(filename, fs.constants.R_OK | fs.constants.X_OK);
              published.verify();
              verifyParents();
              workspace.verify();
              const synced = await syncUpdateDirectory(path.dirname(filename));
              await workspace.write("published.json", {
                schemaVersion: 1,
                phase: "published",
                directorySynced: synced
              });
              await syncUpdateDirectory(workspace.directory);
              published.verify();
            } catch {
              if (published) {
                try {
                  published.verify();
                  verifyParents();
                  workspace.verify();
                  previous.verify();
                  if ((await hashInstallFile(previous.filename, maximumImageSize)).sha256 !== before.sha256)
                    throw unsafe();
                  const rollback = await workspace.copy(
                    "rollback.AppImage",
                    previous.filename,
                    maximumImageSize,
                    mode
                  );
                  if ((await hashInstallFile(rollback.filename, maximumImageSize)).sha256 !== before.sha256)
                    throw unsafe();
                  published.verify();
                  rollback.verify();
                  verifyParents();
                  workspace.verify();
                  await fs.promises.rename(rollback.filename, filename);
                  const restored = captureInstallFile(filename);
                  if (
                    !sameUpdateFile(rollback.stat, restored.stat, true) ||
                    (await hashInstallFile(filename, maximumImageSize)).sha256 !== before.sha256
                  )
                    throw unsafe();
                  const synced = await syncUpdateDirectory(path.dirname(filename));
                  await workspace.write("rolled-back.json", {
                    schemaVersion: 1,
                    phase: "rolled-back",
                    directorySynced: synced
                  });
                  await syncUpdateDirectory(workspace.directory);
                } catch {
                  throw new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
                }
              } else {
                try {
                  original.verify();
                } catch {
                  throw new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
                }
              }
              throw new UpdateInstallationError("UPDATE_INSTALL_REPLACEMENT_FAILED");
            }
            try {
              verifyParents();
              await restart(filename);
            } catch {
              throw new UpdateInstallationError("UPDATE_INSTALL_ACTIVATION_UNCERTAIN");
            }
          }
        });
      } catch (error) {
        await workspace.discard();
        if (error instanceof UpdateInstallationError || signal.aborted) throw error;
        throw new UpdateInstallationError("UPDATE_INSTALL_PREPARE_FAILED");
      }
    }
  });
}
