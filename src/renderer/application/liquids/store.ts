import { createMemo, createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { LiquidSnapshot } from "../../../shared/liquid-inventory";
import type { StorageContainerRow } from "../../../shared/types";
import {
  liquidDetailsCommandSchema,
  type LiquidDetailsCommand
} from "../../../shared/application/liquid-details-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
import { liquidDraft, liquidPatch, type LiquidDraft } from "./model";

export function createLiquidDetailsStore(
  bridge: Pick<ProfileBridge, "getLiquid" | "getIngredientContext" | "saveLiquidDetails">,
  id: string,
  onCommitted: () => Promise<void>
) {
  const operation = createOperation();
  const [snapshot, setSnapshot] = createSignal<LiquidSnapshot | null>(null);
  const [draft, setDraft] = createSignal<LiquidDraft | null>(null);
  const [storage, setStorage] = createSignal<StorageContainerRow[]>([]);
  const [pending, setPending] = createSignal<LiquidDetailsCommand | null>(null);
  const [saved, setSaved] = createSignal(false);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [reloadRequested, setReloadRequested] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const dirty = createMemo(() =>
    Boolean(snapshot() && draft() && JSON.stringify(draft()) !== JSON.stringify(liquidDraft(snapshot()!)))
  );
  const patch = createMemo(() => (snapshot() && draft() ? liquidPatch(draft()!, snapshot()!) : null));
  const locked = () => operation.busy() || pending() !== null || refreshFailed();
  const ready = () => !locked() && dirty() && patch() !== null && Object.keys(patch()!).length > 0;
  const install = (value: LiquidSnapshot) => {
    setSnapshot(value);
    setDraft(liquidDraft(value));
  };
  const load = async () => {
    const [value, context] = await Promise.all([
      unwrap(bridge.getLiquid({ id })),
      unwrap(bridge.getIngredientContext())
    ]);
    if (disposed) return;
    if (!value) throw new ApplicationError("INVALID_INPUT");
    install(value);
    setStorage(context.storage);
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
  const execute = async (command: LiquidDetailsCommand, onSaved?: () => void) => {
    setPending(command);
    try {
      const value = await unwrap(bridge.saveLiquidDetails(command));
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
    storage,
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
    update: (values: Partial<LiquidDraft>) => {
      if (locked() || !draft()) return;
      setDraft((current) => ({ ...current!, ...values }));
      setSaved(false);
      operation.clearError();
    },
    save: (onSaved?: () => void) => {
      if (!ready()) return Promise.resolve();
      const command = liquidDetailsCommandSchema.parse({
        id,
        expectedRevision: snapshot()!.liquid.row_revision,
        expectedPackageManagement: snapshot()!.package_management_enabled,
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
