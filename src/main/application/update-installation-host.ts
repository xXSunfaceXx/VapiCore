import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from "electron";
import {
  installationChannel,
  installationRequestSchema,
  type InstallationState
} from "../../shared/application/update-maintenance-contract";
import type { TrustedSenderRegistry } from "../trusted-ipc";
import type { ProfileService } from "./profile-service";
import type { UpdateRuntimeInput } from "./update-runtime";
import { createPlatformMaintenance } from "./update-maintenance-platform";
import { createWorkspaceUiLease } from "./workspace-ui-lease";
import type { UpdateStagingGuard } from "./update-download";

export { createAppImageRelaunch } from "./update-maintenance-platform";

export function createUpdateInstallationHost(options: {
  input: UpdateRuntimeInput;
  supported: boolean;
  downloads?: { directory: string; stagingGuard?: UpdateStagingGuard };
  service: Pick<ProfileService, "getStatus" | "getUpdateState" | "installUpdate" | "isClosed">;
  ipcMain: Pick<IpcMain, "on" | "off" | "handle" | "removeHandler">;
  registry: TrustedSenderRegistry;
  getWindow: () => BrowserWindow | null;
  getWindows?: () => BrowserWindow[];
  documentUrl: string;
  restart: (filename: string) => Promise<void>;
  restartArgs?: string[];
  quit: () => void;
}) {
  const acquire = createWorkspaceUiLease(options);
  if (options.supported && !options.downloads) throw new Error("UPDATE_INSTALL_UNSUPPORTED");
  let lease: Awaited<ReturnType<typeof acquire>> | undefined;
  let disposed = false;
  let pending: Promise<InstallationState> | null = null;
  let inspected = false;
  let inspection: Promise<InstallationState> | null = null;
  let generation = 0;
  let state: InstallationState = {
    supported: options.supported,
    phase: "idle",
    error: null,
    profileClosed: false
  };
  const set = (change: Partial<InstallationState>) => {
    state = Object.freeze({ ...state, ...change, profileClosed: options.service.isClosed() });
    return state;
  };
  const canShutdown = async () => Boolean(!disposed && lease && (await lease.verify()));
  const isReady = async () =>
    Boolean((await canShutdown()) && (await options.service.getStatus()).phase === "ready");
  const handoff = async () => {
    if (!lease || disposed) throw new Error("UPDATE_INSTALL_BLOCKED");
    await lease.commit();
    set({ phase: "restarting" });
  };
  const maintenance = !options.supported
    ? null
    : createPlatformMaintenance({
        input: options.input,
        downloads: options.downloads!,
        canShutdown,
        isReady,
        handoff,
        args: options.restartArgs ?? [],
        restart: async (filename) => {
          await handoff();
          await options.restart(filename);
        }
      });
  const failure = (error: unknown) => {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    return set({
      phase: ["UPDATE_INSTALL_RECOVERY_REQUIRED", "UPDATE_INSTALL_TARGET_BUSY"].includes(code)
        ? "recovery-required"
        : "failed",
      error: options.service.isClosed()
        ? "uncertain"
        : ["UPDATE_INSTALL_BLOCKED", "UPDATE_INSTALL_BUSY", "DB_BUSY"].includes(code)
          ? "blocked"
          : code === "UPDATE_INSTALL_CLEANUP_FAILED"
            ? "cleanup"
            : ["UPDATE_CHANGED", "UPDATE_INSTALL_TARGET_UNSAFE"].includes(code)
              ? "changed"
              : ["UPDATE_INSTALL_BACKUP_FAILED", "UPDATE_INSTALL_STORAGE_FAILED"].includes(code)
                ? "storage"
                : "internal"
    });
  };
  const inspect = (): Promise<InstallationState> => {
    if (inspection) return inspection;
    if (!maintenance || inspected || pending || disposed) return Promise.resolve(state);
    inspected = true;
    const current = generation;
    inspection = (async () => {
      try {
        const rest = await maintenance.pending();
        if (rest && current === generation && !disposed) set({ phase: "recovery-required", error: null });
      } catch (error) {
        if (current === generation && !disposed) failure(error);
      }
      return state;
    })().finally(() => {
      inspection = null;
    });
    return inspection;
  };
  const run = (offerId?: string) => {
    if (!maintenance || disposed) return Promise.resolve(set({ error: "unsupported", phase: "failed" }));
    if (pending || options.service.isClosed()) return Promise.resolve(state);
    generation++;
    pending = (async () => {
      try {
        if ((await options.service.getStatus()).phase !== "ready")
          throw Object.assign(new Error(), { code: "UPDATE_INSTALL_BLOCKED" });
        if (offerId) {
          const update = await options.service.getUpdateState();
          if (update.phase !== "downloaded" || update.offerId !== offerId)
            throw Object.assign(new Error(), { code: "UPDATE_CHANGED" });
        }
        set({ phase: "preparing", error: null });
        lease = await acquire();
        if (offerId) {
          set({ phase: "installing" });
          await maintenance.install((installer) => options.service.installUpdate({ offerId }, installer));
          set({ phase: "restarting", error: null });
          options.quit();
        } else {
          await maintenance.recover();
          set({ phase: "idle", error: null });
        }
      } catch (error) {
        failure(error);
      } finally {
        if (lease) {
          if (options.service.isClosed()) await lease.seal();
          await lease.release();
        }
        lease = undefined;
      }
      return state;
    })().finally(() => {
      pending = null;
    });
    return pending;
  };
  const trusted = (event: IpcMainInvokeEvent) => {
    if (
      options.registry.assertTrustedSender(event) !== "main" ||
      !(options.getWindows?.() ?? [options.getWindow()]).some(
        (window) => window?.webContents === event.sender
      )
    )
      return false;
    const url = new URL(event.senderFrame!.url);
    url.hash = "";
    return url.href === options.documentUrl;
  };
  options.ipcMain.handle(installationChannel, async (event, ...args: unknown[]) => {
    try {
      if (disposed || !trusted(event)) throw new Error();
    } catch {
      throw new Error("UPDATE_IPC_DENIED");
    }
    const request = installationRequestSchema.safeParse(args[0]);
    if (args.length !== 1 || !request.success) throw new Error("UPDATE_INVALID_INPUT");
    if (request.data.action === "status") return inspect();
    return run(request.data.action === "install" ? request.data.offerId : undefined);
  });
  return {
    busy: () => pending !== null,
    state: () => state,
    waitForIdle: async () => {
      await pending;
    },
    dispose: () => {
      disposed = true;
      generation++;
      options.ipcMain.removeHandler(installationChannel);
    }
  };
}
