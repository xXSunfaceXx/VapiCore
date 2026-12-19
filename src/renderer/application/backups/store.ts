import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../../shared/application/profile-contract";
import type {
  BackupState,
  BackupEntry,
  BackupSettings,
  BackupDelete,
  BackupRestore
} from "../../../shared/application/backup-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

type Command =
  | { kind: "settings"; value: BackupSettings }
  | { kind: "create"; value: { operationId: string } }
  | { kind: "restore"; value: BackupRestore }
  | { kind: "delete"; value: BackupDelete };
type ConfirmationKind = "restore" | "delete";
export function createBackupStore(
  bridge: Pick<
    ProfileBridge,
    | "getBackups"
    | "saveBackupSettings"
    | "createBackup"
    | "restoreBackup"
    | "deleteBackup"
    | "exportDatabaseBackupZip"
  >,
  blocked: () => boolean,
  onRestored: (status: ProfileStatus) => void,
  restoreBlocked: () => boolean = () => false
) {
  const operation = createOperation();
  const reader = createOperation();
  const [data, setData] = createSignal<BackupState | null>(null);
  const [confirmation, setConfirmation] = createSignal<BackupEntry | null>(null);
  const [confirmationKind, setConfirmationKind] = createSignal<ConfirmationKind>("restore");
  const [deletedId, setDeletedId] = createSignal<string | null>(null);
  const [pending, setPending] = createSignal<Command | null>(null);
  const [saved, setSaved] = createSignal<"settingsSaved" | "saved" | "deleted" | "zipSaved" | null>(null);
  let retryZipExport = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const active = () => operation.busy() || pending() !== null || confirmation() !== null;
  const execute = async (command: Command) => {
    retryZipExport = false;
    reader.clearError();
    setPending(command);
    try {
      if (command.kind === "restore") {
        const result = await unwrap(bridge.restoreBackup(command.value));
        if (!disposed) {
          setPending(null);
          setConfirmation(null);
          onRestored(result);
        }
      } else {
        const result = await unwrap(
          command.kind === "create"
            ? bridge.createBackup(command.value)
            : command.kind === "delete"
              ? bridge.deleteBackup(command.value)
              : bridge.saveBackupSettings(command.value)
        );
        if (!disposed) {
          setData(result);
          setPending(null);
          setSaved(
            command.kind === "create" ? "saved" : command.kind === "delete" ? "deleted" : "settingsSaved"
          );
          if (command.kind === "delete") {
            setDeletedId(command.value.backupId);
            setConfirmation(null);
          }
        }
      }
    } catch (error) {
      if (
        !disposed &&
        error instanceof ApplicationError &&
        !isUncertainErrorCode(error.code) &&
        error.code !== "BACKUP_DELETE_PENDING"
      ) {
        setPending(null);
        setConfirmation(null);
      }
      throw error;
    }
  };
  const read = async () => {
    retryZipExport = false;
    const result = await unwrap(bridge.getBackups());
    if (!disposed) setData(result);
  };
  const exportZip = async () => {
    if (active() || reader.busy() || blocked() || disposed) return;
    reader.clearError();
    setSaved(null);
    retryZipExport = true;
    await operation.runAction(async () => {
      const { saved } = await unwrap(bridge.exportDatabaseBackupZip());
      retryZipExport = false;
      if (saved && !disposed) setSaved("zipSaved");
    });
  };
  return {
    data,
    confirmation,
    confirmationKind,
    deletedId,
    pending,
    saved,
    active,
    blocked,
    restoreBlocked,
    exportZip,
    busy: () => operation.busy() || reader.busy(),
    error: () => operation.error() ?? reader.error(),
    load: async () => {
      if (active() || disposed) return;
      setSaved(null);
      operation.clearError();
      await reader.runAction(read);
    },
    create: async () => {
      if (active() || blocked() || disposed) return;
      setSaved(null);
      await operation.runAction(() =>
        execute({ kind: "create", value: { operationId: crypto.randomUUID() } })
      );
    },
    interval: async (interval: BackupSettings["interval"]) => {
      const current = data();
      if (!current || active() || blocked() || disposed || current.interval === interval) return;
      setSaved(null);
      await operation.runAction(() =>
        execute({
          kind: "settings",
          value: { operationId: crypto.randomUUID(), expectedRevision: current.revision, interval }
        })
      );
    },
    restore: (entry: BackupEntry) => {
      if (active() || blocked() || restoreBlocked() || disposed) return;
      setSaved(null);
      operation.clearError();
      setConfirmationKind("restore");
      setConfirmation({ ...entry });
    },
    remove: (entry: BackupEntry) => {
      if (active() || blocked() || disposed) return;
      setSaved(null);
      operation.clearError();
      setConfirmationKind("delete");
      setConfirmation({ ...entry });
    },
    cancel: () => {
      if (!operation.busy() && !pending()) setConfirmation(null);
    },
    confirm: async () => {
      const entry = confirmation();
      if (!entry || operation.busy() || pending() || blocked() || disposed) return;
      if (confirmationKind() === "restore" && restoreBlocked()) return;
      await operation.runAction(() =>
        execute({
          kind: confirmationKind(),
          value: {
            operationId: crypto.randomUUID(),
            backupId: entry.id,
            expectedRevision: entry.revision,
            confirmed: true
          }
        })
      );
    },
    retry: () => {
      if (pending()) return operation.runAction(() => execute(pending()!));
      if (retryZipExport) return exportZip();
      return reader.runAction(async () => {
        operation.clearError();
        await read();
      });
    }
  };
}
export type BackupStore = ReturnType<typeof createBackupStore>;
