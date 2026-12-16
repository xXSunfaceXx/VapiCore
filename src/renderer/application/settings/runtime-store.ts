import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import type {
  RuntimeChange,
  RuntimePatch,
  RuntimeState
} from "../../../shared/application/runtime-settings-contract";
import { isUncertainErrorCode, ApplicationError, unwrap } from "../operation";

export function createRuntimeSettingsStore(
  bridge: Pick<ProfileBridge, "getRuntimeSettings" | "changeRuntimeSettings">,
  onApplied: (key: RuntimePatch["key"]) => Promise<void>,
  blocked: () => boolean
) {
  const [data, setData] = createSignal<RuntimeState | null>(null);
  const [pending, setPending] = createSignal<RuntimeChange | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  let generation = 0;
  let disposed = false;
  let appliedKey: RuntimePatch["key"] | null = null;
  onCleanup(() => {
    disposed = true;
    generation += 1;
  });
  const active = () => busy() || pending() !== null || refreshFailed();
  const fail = (caught: unknown) => {
    if (!disposed) setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
  };
  const read = async () => {
    const expected = ++generation;
    try {
      const result = await unwrap(bridge.getRuntimeSettings());
      if (!disposed && expected === generation) setData(result);
    } catch (caught) {
      if (!disposed && expected === generation) throw caught;
    }
  };
  const load = async () => {
    if (disposed || loading() || active() || error()) return;
    setLoading(true);
    try {
      await read();
    } catch (caught) {
      fail(caught);
    } finally {
      if (!disposed) setLoading(false);
    }
  };
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await read();
      if (!disposed && appliedKey) await onApplied(appliedKey);
      appliedKey = null;
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const execute = async (command: RuntimeChange) => {
    setPending(command);
    try {
      const result = await unwrap(bridge.changeRuntimeSettings(command));
      if (disposed) return;
      setData(result);
      appliedKey = command.patch.key;
      setPending(null);
      setSaved(true);
      await refresh();
    } catch (caught) {
      if (disposed) return;
      if (caught instanceof ApplicationError && !isUncertainErrorCode(caught.code)) setPending(null);
      fail(caught);
    }
  };
  const run = async (action: () => Promise<void>) => {
    if (disposed || busy()) return;
    generation += 1;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      fail(caught);
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  return {
    data,
    pending,
    busy,
    loading,
    error,
    refreshFailed,
    saved,
    active,
    blocked,
    load,
    change: async (patch: RuntimePatch) => {
      const current = data();
      if (!current || active() || blocked() || error() || current.values[patch.key] === patch.value) return;
      setSaved(false);
      await run(() =>
        execute({ operationId: crypto.randomUUID(), expectedRevision: current.revision, patch })
      );
    },
    retry: () => {
      const command = pending();
      const needsRefresh = refreshFailed();
      return run(async () => {
        if (command) await execute(command);
        else if (needsRefresh) await refresh();
        else await read();
      });
    }
  };
}
export type RuntimeSettingsStore = ReturnType<typeof createRuntimeSettingsStore>;
