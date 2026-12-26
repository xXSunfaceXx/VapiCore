import { workspaceCommandEffect } from "./workspace-command-effects";
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from "electron";
import type { TrustedSenderRegistry } from "../trusted-ipc";
import type { ProfileCommand } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import {
  workspaceWindowChannel,
  workspaceChangedChannel,
  workspaceWindowRequestSchema,
  type WorkspacePage,
  type WorkspaceChange
} from "../../shared/application/workspace-window-contract";
import { createUpdateUiLease } from "./update-ui-lease";
import { ProfileServiceError } from "./profile-command-context";
import { recipeFolderStateSchema } from "../../shared/application/recipe-folder-contract";

const folderProgressSchema = recipeFolderStateSchema.pick({ imported: true, phase: true }).strip();

/** One profile service and one serialized database queue serve every registered workspace. */
export function createWorkspaceWindows(options: {
  ipcMain: Pick<IpcMain, "handle" | "removeHandler" | "on" | "off">;
  registry: TrustedSenderRegistry;
  documentUrl: string;
  getMainWindow: () => BrowserWindow | null;
  getStatus: () => Promise<ProfileStatus>;
  createWindow: (page: WorkspacePage) => BrowserWindow;
  loadWindow: (window: BrowserWindow) => Promise<unknown>;
  blocked: () => boolean;
}) {
  const detached = new Map<WorkspacePage, BrowserWindow>();
  const opening = new Set<WorkspacePage>();
  let owner: number | null = null;
  let preparing = false;
  let revision = 0;
  let disposed = false;
  const pendingNotifications = new Set<WorkspaceChange["kind"]>();
  let generation = 0;
  let folderTimer: ReturnType<typeof setTimeout> | null = null;
  const folderSenders = new Set<number>();
  const windows = () =>
    [options.getMainWindow(), ...detached.values()].filter((window): window is BrowserWindow =>
      Boolean(window && !window.isDestroyed())
    );
  const trusted = (event: IpcMainInvokeEvent) => {
    if (
      options.registry.assertTrustedSender(event) !== "main" ||
      !windows().some((window) => window.webContents === event.sender)
    )
      return false;
    const url = new URL(event.senderFrame!.url);
    url.hash = "";
    return url.href === options.documentUrl;
  };
  const announce = (sender: number, kind: WorkspaceChange["kind"]) => {
    const change = { kind, revision: ++revision };
    for (const window of windows()) {
      if (window.webContents.id !== sender && !window.webContents.isDestroyed())
        try {
          window.webContents.send(workspaceChangedChannel, change);
        } catch {
          /* A closed peer cannot invalidate a committed write. */
        }
    }
  };
  const clearFolderNotifications = () => {
    if (folderTimer !== null) clearTimeout(folderTimer);
    folderTimer = null;
    folderSenders.clear();
  };
  const flushFolderNotifications = () => {
    const senders = [...folderSenders];
    clearFolderNotifications();
    if (!disposed && senders.length) announce(senders.length === 1 ? senders[0]! : -1, "data");
  };
  const queueFolderNotification = (sender: number) => {
    folderSenders.add(sender);
    if (folderTimer !== null) return;
    const capturedGeneration = generation;
    folderTimer = setTimeout(() => {
      if (capturedGeneration === generation) flushFolderNotifications();
    }, 750);
    folderTimer.unref?.();
  };
  options.ipcMain.handle(workspaceWindowChannel, async (event, ...args: unknown[]) => {
    try {
      if (disposed || !trusted(event)) throw new Error();
    } catch {
      throw new Error("WORKSPACE_IPC_DENIED");
    }
    const request = workspaceWindowRequestSchema.safeParse(args[0]);
    if (args.length !== 1 || !request.success) throw new Error("WORKSPACE_INVALID_INPUT");
    if (request.data.action === "context")
      return {
        page: [...detached].find(([, window]) => window.webContents === event.sender)?.[0] ?? null,
        error: null
      };
    if (request.data.action === "retry-totp-setup") {
      const requestGeneration = generation;
      const main = options.getMainWindow();
      if (!main || main.webContents !== event.sender || owner !== null || options.blocked())
        return { page: null, error: "blocked" };
      const status = await options.getStatus();
      if (
        disposed ||
        owner !== null ||
        options.blocked() ||
        status.phase !== "ready" ||
        !status.totpSetupPending ||
        generation !== requestGeneration ||
        main !== options.getMainWindow() ||
        !trusted(event)
      )
        return { page: null, error: "blocked" };
      // Chromium caches a failed module import until the trusted document is reloaded.
      main.webContents.reload();
      return { page: null, error: null };
    }
    const page = request.data.page;
    if (owner !== null || options.blocked() || opening.has(page)) return { page, error: "blocked" };
    opening.add(page);
    try {
      const status = await options.getStatus();
      if (
        status.phase !== "ready" ||
        status.totpSetupPending ||
        disposed ||
        owner !== null ||
        options.blocked()
      )
        return { page, error: "blocked" };
      const existing = detached.get(page);
      if (existing && !existing.isDestroyed()) {
        if (existing.isMinimized()) existing.restore();
        existing.show();
        existing.focus();
        return { page, error: null };
      }
      const window = options.createWindow(page);
      detached.set(page, window);
      window.once("closed", () => {
        if (detached.get(page) === window) detached.delete(page);
      });
      try {
        await options.loadWindow(window);
      } catch {
        window.destroy();
        return { page, error: "unavailable" };
      }
      return { page, error: null };
    } finally {
      opening.delete(page);
    }
  });
  const run = async <T>(
    sender: number,
    command: ProfileCommand,
    action: () => Promise<T>,
    autoAllowed?: () => boolean
  ): Promise<T> => {
    if (disposed || (autoAllowed && (!autoAllowed() || !windows().length)))
      throw new ProfileServiceError("WORKSPACE_BUSY");
    const capturedGeneration = generation;
    const effect = workspaceCommandEffect(command);
    const { flushing, exclusive } = effect;
    if (!effect.read && ((owner !== null && !(preparing && flushing)) || (options.blocked() && !flushing)))
      throw new ProfileServiceError("WORKSPACE_BUSY");
    const leases: Array<Awaited<ReturnType<ReturnType<typeof createUpdateUiLease>>>> = [];
    if (exclusive) {
      if (opening.size) throw new ProfileServiceError("WORKSPACE_BUSY");
      owner = sender;
      preparing = true;
    }
    try {
      if (exclusive) {
        for (const window of windows().filter((entry) => entry.webContents.id !== sender)) {
          // Locked/access windows have no data or drafts to flush.
          const status = await options.getStatus();
          if (autoAllowed && (disposed || !autoAllowed() || status.phase !== "ready" || !status.encrypted))
            throw new ProfileServiceError("WORKSPACE_BUSY");
          if (status.phase !== "ready") break;
          try {
            leases.push(
              await createUpdateUiLease({
                ...options,
                getWindow: () => window,
                automaticLock: Boolean(autoAllowed),
                preserveDrafts: effect.preservesDrafts
              })()
            );
          } catch {
            if (!autoAllowed && !window.isDestroyed()) {
              window.show();
              window.focus();
            }
            throw new ProfileServiceError("WORKSPACE_BUSY");
          }
        }
        preparing = false;
        for (const lease of leases)
          if (!(await lease.verify())) throw new ProfileServiceError("WORKSPACE_BUSY");
      }
      if (disposed || (autoAllowed && !autoAllowed())) throw new ProfileServiceError("WORKSPACE_BUSY");
      if (effect.change === "profile") {
        // Finish old-profile invalidations before a lock/switch can change the owning database.
        flushFolderNotifications();
        generation++;
      }
      const result = await action();
      if (command === "stepRecipeImportFolder") {
        const progress = folderProgressSchema.parse(result);
        if (capturedGeneration === generation) {
          if (progress.imported > 0) queueFolderNotification(sender);
          if (progress.phase !== "running") flushFolderNotifications();
        }
      } else {
        if (
          capturedGeneration === generation &&
          (command === "cancelRecipeImportFolder" || command === "pickRecipeImportFolder")
        )
          flushFolderNotifications();
        if (effect.change) announce(sender, effect.change);
      }
      return result;
    } catch (error) {
      // Earlier chunks remain committed even if a later parse/write fails or its sender goes away.
      if (command === "stepRecipeImportFolder" && capturedGeneration === generation)
        flushFolderNotifications();
      throw error;
    } finally {
      for (const lease of leases.reverse()) await lease.release();
      if (exclusive) {
        owner = null;
        preparing = false;
      }
    }
  };
  return {
    notify: (kind: "data" | "network") => {
      if (disposed) return;
      const scheduled = pendingNotifications.size > 0;
      pendingNotifications.add(kind);
      if (!scheduled)
        queueMicrotask(() => {
          const kinds = [...pendingNotifications];
          pendingNotifications.clear();
          if (!disposed) for (const change of kinds) announce(-1, change);
        });
    },
    windows,
    pageFor: (sender: number) =>
      [...detached].find(([, window]) => window.webContents.id === sender)?.[0] ?? null,
    busy: () => owner !== null || opening.size > 0,
    run: <T>(sender: number, command: ProfileCommand, action: () => Promise<T>) =>
      run(sender, command, action),
    runAutomaticLock: <T>(action: () => Promise<T>, allowed: () => boolean) =>
      run(-1, "lock", action, allowed),
    dispose: () => {
      disposed = true;
      clearFolderNotifications();
      options.ipcMain.removeHandler(workspaceWindowChannel);
    }
  };
}
