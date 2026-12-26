import { createSignal, onCleanup } from "solid-js";
import type { ProfileResult, ProfileErrorCode } from "../../shared/application/profile-bridge";

export class ApplicationError extends Error {
  constructor(readonly code: ProfileErrorCode) {
    super(code);
  }
}
export const isUncertainErrorCode = (code: ProfileErrorCode) =>
  ["PROFILE_OPERATION_FAILED", "IPC_PROTOCOL_ERROR", "LOCATION_WRITE_FAILED"].includes(code);

export async function unwrap<Value>(promise: Promise<ProfileResult<Value>>): Promise<Value> {
  const result = await promise;
  if (!result.ok) throw new ApplicationError(result.error.code);
  return result.value;
}

export function createOperation() {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  return {
    busy,
    error,
    clearError: () => setError(null),
    runAction: async (action: () => Promise<void>) => {
      if (busy() || disposed) return;
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (caught) {
        if (!disposed)
          setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
      } finally {
        if (!disposed) setBusy(false);
      }
    }
  };
}

// Retrying a failed read must never repeat the write that has already succeeded.
export function createCommittedRefresh(reload: () => Promise<void>, disposed: () => boolean) {
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const refresh = async () => {
    if (disposed()) return;
    setRefreshFailed(false);
    try {
      await reload();
    } catch {
      if (!disposed()) setRefreshFailed(true);
    }
  };
  return { refresh, refreshFailed };
}
