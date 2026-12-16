import { createSignal } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import {
  isPackageFeature,
  type FeatureChange,
  type FeatureKey,
  type FeatureState
} from "../../../shared/application/features-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

export function createFeatureStore(
  bridge: Pick<ProfileBridge, "getFeatureState" | "changeFeature">,
  onApplied: () => Promise<void>,
  blocked: () => boolean
) {
  const operation = createOperation();
  const [data, setData] = createSignal<FeatureState | null>(null);
  const [confirmation, setConfirmation] = createSignal<FeatureChange | null>(null);
  const [pending, setPending] = createSignal<FeatureChange | null>(null);
  const [saved, setSaved] = createSignal(false);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const active = () => operation.busy() || confirmation() !== null || pending() !== null || refreshFailed();
  const read = async () => {
    setData(await unwrap(bridge.getFeatureState()));
  };
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await read();
      await onApplied();
    } catch {
      setRefreshFailed(true);
    }
  };
  const execute = async (command: FeatureChange) => {
    setPending(command);
    try {
      const result = await unwrap(bridge.changeFeature(command));
      setData(result);
      setPending(null);
      setConfirmation(null);
      setSaved(true);
      await refresh();
    } catch (error) {
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setConfirmation(null);
      }
      throw error;
    }
  };
  return {
    data,
    confirmation,
    pending,
    saved,
    refreshFailed,
    active,
    busy: operation.busy,
    error: operation.error,
    blocked,
    load: async () => {
      if (active()) return;
      await operation.runAction(read);
    },
    change: async (key: FeatureKey, enabled: boolean) => {
      const current = data();
      if (!current || active() || blocked() || operation.error() || current.values[key] === enabled) return;
      setSaved(false);
      const command: FeatureChange = {
        operationId: crypto.randomUUID(),
        expectedRevision: current.revision,
        key,
        enabled,
        ...(isPackageFeature(key) && !enabled ? { confirmCollapse: true as const } : {})
      };
      if (command.confirmCollapse) setConfirmation(command);
      else await operation.runAction(() => execute(command));
    },
    confirm: () =>
      operation.runAction(async () => {
        if (confirmation() && !blocked()) await execute(confirmation()!);
      }),
    cancel: () => {
      if (operation.busy() || pending()) return;
      setConfirmation(null);
      operation.clearError();
    },
    retry: () =>
      operation.runAction(async () => {
        if (pending()) await execute(pending()!);
        else if (refreshFailed()) await refresh();
        else {
          await read();
          await onApplied();
        }
      })
  };
}
export type FeatureStore = ReturnType<typeof createFeatureStore>;
