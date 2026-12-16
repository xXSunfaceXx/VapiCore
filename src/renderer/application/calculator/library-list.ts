import { createSignal, onCleanup } from "solid-js";
import type { ProfileErrorCode } from "../../../shared/application/profile-bridge";
import { stableRows } from "../../utils/stable-rows";
import { ApplicationError } from "../operation";

export function createLibraryList<Row extends { id: string }>(read: () => Promise<Row[]>) {
  const [rows, setRows] = createSignal<Row[]>([]);
  const [ready, setReady] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  let generation = 0;
  let disposed = false;
  let request: Promise<void> | null = null;
  onCleanup(() => {
    disposed = true;
    generation++;
  });
  const refresh = () => {
    if (disposed) return Promise.resolve();
    const version = ++generation;
    setLoading(true);
    setError(null);
    request = read()
      .then(
        (next) => {
          if (version !== generation) return;
          setRows((previous) => stableRows(previous, next, (row) => row.id));
          setReady(true);
        },
        (cause: unknown) => {
          if (version !== generation) return;
          setError(cause instanceof ApplicationError ? cause.code : "PROFILE_OPERATION_FAILED");
          throw cause;
        }
      )
      .finally(() => {
        if (version === generation) {
          request = null;
          setLoading(false);
        }
      });
    return request;
  };
  const ensure = () => request ?? (ready() && !error() ? Promise.resolve() : refresh());
  return {
    rows,
    setRows,
    ready,
    loading,
    error,
    ensure,
    refreshIfRequested: () => (generation ? refresh() : Promise.resolve()),
    retryIfRequested: () => (generation ? ensure() : Promise.resolve())
  };
}
