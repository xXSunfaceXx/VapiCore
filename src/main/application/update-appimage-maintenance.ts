import fs from "node:fs";
import { createAppImageInstaller } from "./update-appimage";
import { createAppImageRecovery } from "./update-appimage-recovery";
import { withLinuxProgramLock } from "./update-program-lock";
import { readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";
import { UpdateInstallationError, type UpdateInstallerPort } from "./update-installation";
import { createDownloadOwnership } from "./update-download-ownership";
import type { UpdateStagingGuard } from "./update-download";

export function createAppImageMaintenance(options: {
  input: UpdateRuntimeInput;
  canShutdown: UpdateInstallerPort["canShutdown"];
  isReady: () => Promise<boolean>;
  restart: (filename: string) => Promise<void>;
  downloads?: { directory: string; stagingGuard?: UpdateStagingGuard };
}) {
  const input = Object.freeze({
    ...options.input,
    environment: Object.freeze({ ...options.input.environment })
  });
  const { canShutdown, isReady, restart } = options;
  if (
    process.platform !== "linux" ||
    input.platform !== "linux" ||
    typeof canShutdown !== "function" ||
    typeof isReady !== "function" ||
    typeof restart !== "function"
  )
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  const recovery = createAppImageRecovery({ input, isReady, withExclusiveProgram: withLinuxProgramLock });
  const ownership = () =>
    options.downloads ? createDownloadOwnership({ input, ...options.downloads }) : null;
  return Object.freeze({
    recovery,
    pending: async () => (await recovery.inspect()).phase !== "none" || Boolean(ownership()?.exists()),
    recover: async () => {
      const filename = fs.realpathSync(input.environment.APPIMAGE!);
      return withLinuxProgramLock(filename, async (verifyLease) => {
        if (!(await isReady())) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
        const guarded = createAppImageRecovery({
          input,
          isReady,
          withExclusiveProgram: async (target, action) => {
            if (target !== filename) throw new UpdateInstallationError("UPDATE_INSTALL_TARGET_UNSAFE");
            verifyLease();
            await action(verifyLease);
            verifyLease();
          }
        });
        const state = await guarded.inspect();
        const owner = ownership();
        await owner?.validate(verifyLease);
        if (state.phase !== "none") {
          if (state.active === "next") await guarded.confirm();
          else await guarded.discard();
        }
        if (!(await isReady())) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
        await owner?.cleanup(verifyLease);
      });
    },
    install: async <T>(operation: (installer: UpdateInstallerPort) => Promise<T>) => {
      if (typeof operation !== "function") throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
      const release = readUpdateRelease(input.resourcesDirectory);
      if (!release) throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
      const runtime = resolveRuntimeUpdateTarget(input, release);
      if (!["appimage", "portable-zip"].includes(runtime.target.format))
        throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
      const filename = fs.realpathSync(input.environment.APPIMAGE!);
      return withLinuxProgramLock(filename, async (verifyLease) => {
        runtime.verify();
        verifyLease();
        const owner = ownership();
        if (owner?.exists()) throw new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
        const installer = createAppImageInstaller({ input, canShutdown, restart, verifyLease });
        return operation({
          canShutdown: installer.canShutdown,
          prepare: async (source, signal) => {
            const plan = await installer.prepare(source, signal);
            try {
              const finalizeDiscard = await owner?.prepare(source, verifyLease);
              return { ...plan, finalizeDiscard };
            } catch (error) {
              await plan.discard();
              throw error;
            }
          }
        });
      });
    }
  });
}
