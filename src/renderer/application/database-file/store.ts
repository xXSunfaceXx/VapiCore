import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import {
  databaseFileNameSchema,
  normalizeDatabaseFileName,
  type DatabaseFileState,
  type DatabaseFileRename
} from "../../../shared/application/database-file-contract";
import { isUncertainErrorCode, createOperation, ApplicationError, unwrap } from "../operation";
export function createDatabaseFileStore(
  bridge: Pick<ProfileBridge, "getDatabaseFile" | "renameDatabaseFile">,
  blocked: () => boolean
) {
  const reader = createOperation(),
    operation = createOperation();
  const [data, setData] = createSignal<DatabaseFileState | null>(null),
    [value, setValue] = createSignal("");
  const [confirmation, setConfirmation] = createSignal<DatabaseFileRename | null>(null),
    [pending, setPending] = createSignal<DatabaseFileRename | null>(null);
  const [saved, setSaved] = createSignal(false),
    [invalid, setInvalid] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const dirty = () => Boolean(data() && value() !== data()!.name);
  const active = () => operation.busy() || confirmation() !== null || pending() !== null;
  const execute = async (command: DatabaseFileRename) => {
    setPending(command);
    try {
      const result = await unwrap(bridge.renameDatabaseFile(command));
      if (!disposed) {
        setData(result);
        setValue(result.name);
        setPending(null);
        setConfirmation(null);
        setSaved(true);
      }
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setConfirmation(null);
      }
      throw error;
    }
  };
  const load = async () => {
    if (disposed || active() || dirty()) return;
    await reader.runAction(async () => {
      const result = await unwrap(bridge.getDatabaseFile());
      if (!disposed) {
        setData(result);
        setValue(result.name);
      }
    });
  };
  const discardDraft = () => {
    if (!active()) {
      setValue(data()?.name ?? "");
      setInvalid(false);
      operation.clearError();
    }
  };
  return {
    value,
    data,
    confirmation,
    pending,
    saved,
    invalid,
    dirty,
    active,
    blocked,
    load,
    discardDraft,
    busy: () => operation.busy() || reader.busy(),
    error: () => operation.error() ?? reader.error(),
    edit: (next: string) => {
      if (!active() && !blocked()) {
        setValue(next);
        setSaved(false);
        setInvalid(false);
      }
    },
    request: () => {
      if (disposed || active() || blocked() || !data()) return;
      let name: string;
      try {
        if (!value().trim()) throw new Error();
        name = databaseFileNameSchema.parse(normalizeDatabaseFileName(value()));
      } catch {
        setInvalid(true);
        return;
      }
      setInvalid(false);
      setValue(name);
      operation.clearError();
      reader.clearError();
      if (name === data()!.name) return;
      setConfirmation({
        name,
        expectedRevision: data()!.revision,
        operationId: crypto.randomUUID(),
        confirmed: true
      });
    },
    cancel: () => {
      if (!operation.busy() && !pending()) setConfirmation(null);
    },
    confirm: async () => {
      const command = confirmation();
      if (!disposed && command && !pending() && !blocked()) await operation.runAction(() => execute(command));
    },
    retry: async () => {
      const command = pending();
      if (command) await operation.runAction(() => execute(command));
      else {
        operation.clearError();
        discardDraft();
        await load();
      }
    }
  };
}
export type DatabaseFileStore = ReturnType<typeof createDatabaseFileStore>;
