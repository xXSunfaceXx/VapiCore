import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import {
  resetActions,
  type ResetAction,
  type ResetPreview,
  type ResetResult
} from "../../../shared/application/settings-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

export function createResetStore(
  bridge: Pick<ProfileBridge, "previewDataReset" | "commitDataReset">,
  onApplied: () => Promise<void>,
  blocked: () => boolean
) {
  const operation = createOperation();
  const [selected, setSelected] = createSignal<ResetAction[]>([]);
  const [preview, setPreview] = createSignal<ResetPreview | null>(null);
  const [pending, setPending] = createSignal<{ token: string } | null>(null);
  const [result, setResult] = createSignal<ResetResult | null>(null);
  const [empty, setEmpty] = createSignal(false);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const active = () => operation.busy() || preview() !== null || pending() !== null || refreshFailed();
  const changeSelection = (actions: ResetAction[]) => {
    if (active() || blocked() || disposed) return;
    setSelected(actions);
    setResult(null);
    setEmpty(false);
    operation.clearError();
  };
  const refresh = async () => {
    setRefreshFailed(true);
    await onApplied();
    if (!disposed) setRefreshFailed(false);
  };
  const commit = async () => {
    const command = pending();
    if (!command) return;
    try {
      const value = await unwrap(bridge.commitDataReset(command));
      if (disposed) return;
      setPending(null);
      setPreview(null);
      setResult(value);
      setSelected([]);
      await refresh();
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setPreview(null);
      }
      throw error;
    }
  };
  return {
    preview,
    pending,
    result,
    empty,
    refreshFailed,
    active,
    blocked,
    busy: operation.busy,
    error: operation.error,
    selected,
    allSelected: () => resetActions.every((action) => selected().includes(action)),
    selectAll: (checked: boolean) => changeSelection(checked ? [...resetActions] : []),
    select: (action: ResetAction, checked: boolean) => {
      changeSelection(resetActions.filter((item) => (item === action ? checked : selected().includes(item))));
    },
    begin: () => {
      if (active() || blocked() || disposed || !selected().length) return Promise.resolve();
      const actions = [...selected()];
      setResult(null);
      setEmpty(false);
      return operation.runAction(async () => {
        const value = await unwrap(bridge.previewDataReset({ actions }));
        if (!disposed) {
          const hasData = value.areas.some((area) => area.count > 0);
          setEmpty(!hasData);
          setPreview(hasData ? value : null);
        }
      });
    },
    cancel: () => {
      if (!operation.busy() && !pending()) {
        setPreview(null);
        operation.clearError();
      }
    },
    confirm: () => {
      const value = preview();
      if (!value || operation.busy() || pending() || blocked()) return Promise.resolve();
      setPending({ token: value.token });
      return operation.runAction(commit);
    },
    retry: () => {
      if (operation.busy() || blocked()) return Promise.resolve();
      return operation.runAction(async () => {
        if (refreshFailed()) await refresh();
        else if (pending()) await commit();
      });
    }
  };
}
export type ResetStore = ReturnType<typeof createResetStore>;
