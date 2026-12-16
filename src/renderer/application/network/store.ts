import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import {
  defaultCatalogUpdateSelection,
  type CatalogUpdateSelection,
  type NetworkState
} from "../../../shared/application/network-contract";
import { ApplicationError, unwrap } from "../operation";

export function createNetworkStore(
  bridge: Pick<
    ProfileBridge,
    "getNetworkState" | "saveNetworkPermission" | "startCatalogUpdate" | "cancelCatalogUpdate"
  >
) {
  const [data, setData] = createSignal<NetworkState | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [uncertain, setUncertain] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [selection, setSelection] = createSignal(defaultCatalogUpdateSelection());
  let selectionEdited = false;
  let disposed = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let invalidated = false;
  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const apply = (next: NetworkState) => {
    setData(next);
    if (!selectionEdited || next.job.phase === "running") {
      setSelection(next.job.phase === "running" ? next.selection : defaultCatalogUpdateSelection());
      if (next.job.phase === "running") selectionEdited = false;
    }
  };
  const poll = () => {
    clearTimer();
    if (!disposed && !error() && data()?.job.phase === "running") timer = setTimeout(() => void load(), 1000);
  };
  const fail = (caught: unknown) =>
    setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
  const load = async () => {
    if (disposed) return;
    if (busy()) {
      invalidated = true;
      return;
    }
    invalidated = false;
    clearTimer();
    const current = ++generation;
    setLoading(true);
    setError(null);
    try {
      const next = await unwrap(bridge.getNetworkState());
      if (!disposed && current === generation) {
        apply(next);
        setUncertain(false);
      }
    } catch (caught) {
      if (!disposed && current === generation) fail(caught);
    } finally {
      if (!disposed && current === generation) {
        setLoading(false);
        poll();
      }
    }
  };
  const command = async (action: () => Promise<NetworkState>, permission = false) => {
    if (disposed || busy()) return;
    clearTimer();
    generation++;
    setLoading(false);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const next = await action();
      if (!disposed) {
        apply(next);
        setSaved(permission);
      }
    } catch (caught) {
      if (!disposed) {
        setUncertain(true);
        fail(caught);
      }
    } finally {
      if (!disposed) {
        setBusy(false);
        if (invalidated) void load();
        else poll();
      }
    }
  };
  onCleanup(() => {
    disposed = true;
    generation++;
    clearTimer();
  });
  const permissionDisabled = () => disposed || busy() || uncertain() || !data();
  return {
    permissionDisabled,
    data,
    loading,
    busy,
    error,
    saved,
    uncertain,
    selection,
    select: (value: CatalogUpdateSelection) => {
      if (busy() || data()?.job.phase === "running") return;
      selectionEdited = true;
      setSelection(value);
    },
    load,
    setEnabled: (enabled: boolean) => {
      const current = data();
      if (!current || permissionDisabled()) return;
      return command(
        () => unwrap(bridge.saveNetworkPermission({ enabled, expectedRevision: current.revision })),
        true
      );
    },
    start: () => {
      const current = data();
      if (!current?.enabled || error() || uncertain() || current.job.phase === "running") return;
      const selected = { ...selection() };
      if (!selected.catalog && selected.curves === "none") return;
      return command(() =>
        unwrap(
          bridge.startCatalogUpdate({
            operationId: crypto.randomUUID(),
            expectedJobId: current.job.id,
            selection: selected
          })
        )
      );
    },
    cancel: () => {
      const current = data();
      if (!current?.job.id || current.job.phase !== "running") return;
      return command(() => unwrap(bridge.cancelCatalogUpdate({ jobId: current.job.id! })));
    }
  };
}
export type NetworkStore = ReturnType<typeof createNetworkStore>;
