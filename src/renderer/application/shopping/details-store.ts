import { createMemo, createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ShoppingDetailsContext } from "../../../shared/application/shopping-details-contract";
import {
  shoppingDetailsCommandSchema,
  type ShoppingDetailsCommand
} from "../../../shared/application/shopping-details-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
import {
  updateShoppingDetailsDraft,
  shoppingDetailsDraft,
  shoppingDetailsPatch,
  type ShoppingDetailsDraft
} from "./details-model";

export function createShoppingDetailsStore(
  bridge: Pick<ProfileBridge, "getShoppingDetails" | "saveShoppingDetails">,
  id: string,
  onCommitted: () => Promise<void>
) {
  const operation = createOperation();
  const [snapshot, setSnapshot] = createSignal<ShoppingDetailsContext | null>(null);
  const [draft, setDraft] = createSignal<ShoppingDetailsDraft | null>(null);
  const [pending, setPending] = createSignal<ShoppingDetailsCommand | null>(null);
  const [saved, setSaved] = createSignal(false);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [reloadRequested, setReloadRequested] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const dirty = createMemo(() =>
    Boolean(
      snapshot() && draft() && JSON.stringify(draft()) !== JSON.stringify(shoppingDetailsDraft(snapshot()!))
    )
  );
  const patch = createMemo(() =>
    snapshot() && draft() ? shoppingDetailsPatch(draft()!, snapshot()!) : null
  );
  const locked = () => operation.busy() || pending() !== null || refreshFailed();
  const ready = () => !locked() && dirty() && patch() !== null && Object.keys(patch()!).length > 0;
  const install = (value: ShoppingDetailsContext) => {
    setSnapshot(value);
    setDraft(shoppingDetailsDraft(value));
  };
  const load = async () => {
    const value = await unwrap(bridge.getShoppingDetails({ id }));
    if (disposed) return;
    if (!value) throw new ApplicationError("INVALID_INPUT");
    install(value);
    setSaved(false);
    setReloadRequested(false);
  };
  const refresh = async () => {
    try {
      await onCommitted();
      if (!disposed) setRefreshFailed(false);
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const execute = async (command: ShoppingDetailsCommand, onSaved?: () => void) => {
    setPending(command);
    try {
      const value = await unwrap(bridge.saveShoppingDetails(command));
      if (disposed) return;
      setPending(null);
      install(value);
      setSaved(true);
      onSaved?.();
      await refresh();
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code))
        setPending(null);
      throw error;
    }
  };
  return {
    snapshot,
    draft,
    dirty,
    pending,
    ready,
    locked,
    saved,
    refreshFailed,
    reloadRequested,
    invalid: () => dirty() && patch() === null,
    busy: operation.busy,
    error: operation.error,
    load: () => operation.runAction(load),
    update: (values: Partial<ShoppingDetailsDraft>) => {
      if (locked() || !draft()) return;
      setDraft((current) => updateShoppingDetailsDraft(current!, values));
      setSaved(false);
      operation.clearError();
    },
    save: (onSaved?: () => void) => {
      if (!ready()) return Promise.resolve();
      const command = shoppingDetailsCommandSchema.parse({
        id,
        revision: snapshot()!.revision,
        operationId: crypto.randomUUID(),
        patch: patch()
      });
      return operation.runAction(() => execute(command, onSaved));
    },
    retry: () =>
      operation.runAction(async () => {
        if (pending()) await execute(pending()!);
        else if (!snapshot()) await load();
      }),
    requestReload: () => {
      if (locked()) return;
      if (dirty()) setReloadRequested(true);
      else void operation.runAction(load);
    },
    confirmReload: () => {
      if (!locked()) return operation.runAction(load);
    },
    cancelReload: () => setReloadRequested(false),
    refresh: () => operation.runAction(refresh)
  };
}
