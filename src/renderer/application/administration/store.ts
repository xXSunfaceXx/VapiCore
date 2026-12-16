import { createSignal } from "solid-js";
import type { ProfileResult } from "../../../shared/application/profile-bridge";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

export function createAdministrationStore<Context extends { revision: string }, Change>(
  read: () => Promise<ProfileResult<Context>>,
  write: (command: {
    operationId: string;
    revision: string;
    change: Change;
  }) => Promise<ProfileResult<Context>>,
  onCommitted: () => Promise<void>
) {
  const operation = createOperation();
  const [context, setContext] = createSignal<Context | null>(null);
  const [pending, setPending] = createSignal<{
    operationId: string;
    revision: string;
    change: Change;
  } | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await onCommitted();
    } catch {
      setRefreshFailed(true);
    }
  };
  const execute = async (command: NonNullable<ReturnType<typeof pending>>) => {
    setPending(command);
    try {
      const next = await unwrap(write(command));
      setContext(() => next);
      setPending(null);
      setSaved(true);
    } catch (error) {
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) setPending(null);
      throw error;
    }
    await refresh();
  };
  const locked = () => operation.busy() || pending() !== null;
  const load = () =>
    operation.runAction(async () => {
      if (pending()) return;
      setSaved(false);
      const next = await unwrap(read());
      setContext(() => next);
    });
  return {
    context,
    pending,
    refreshFailed,
    saved,
    locked,
    busy: operation.busy,
    error: operation.error,
    load,
    refresh,
    retry: () => (pending() ? operation.runAction(() => execute(pending()!)) : load()),
    change: async (change: Change) => {
      if (locked() || !context() || operation.error()) return false;
      setSaved(false);
      await operation.runAction(() =>
        execute({ operationId: crypto.randomUUID(), revision: context()!.revision, change })
      );
      return !operation.error();
    }
  };
}
