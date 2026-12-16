import { emptyMetadata, metadataAllowed, toMetadataPatch, type MetadataDraft } from "./model";
import { createMemo, createSignal } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  MetadataSelection,
  MetadataAction,
  MetadataContext,
  MetadataCommand
} from "../../../shared/application/metadata-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

export function initialMetadata(context: MetadataContext, action: MetadataAction): MetadataDraft {
  if (action === "storage") {
    const packages = context.group === "ingredients" && !context.stockEditable;
    const first = context.targets[0]!.storageContainerId;
    const containerId =
      !packages &&
      context.targets.every((row) => row.storageContainerId === first) &&
      (first === null || context.storage.containers.some((row) => row.id === first))
        ? first
        : undefined;
    return {
      action,
      containerId,
      ...(packages && { keepPackagePositions: true as const }),
      positions: context.targets.map((row) => ({
        id: row.id,
        position: packages ? "" : (row.storagePosition ?? "")
      }))
    };
  }
  if (action === "stock" || action === "price") return emptyMetadata(action);
  if (action === "rating")
    return {
      action,
      rating: context.targets.every((target) => target.rating === context.targets[0]!.rating)
        ? context.targets[0]!.rating
        : 0
    };
  const available = new Set(context.catalog.entries.map((entry) => entry.id));
  return {
    action,
    categories: [...new Set(context.targets.flatMap((target) => target.categories))]
      .filter((id) => available.has(id))
      .sort()
  };
}

export function createMetadataStore(
  bridge: ProfileBridge,
  selection: MetadataSelection,
  action: MetadataAction,
  onCommitted: () => Promise<void>
) {
  const request = { group: selection.group, ids: [...selection.ids] };
  const operation = createOperation();
  const [context, setContext] = createSignal<MetadataContext | null>(null);
  const [patch, setPatch] = createSignal<MetadataDraft>(emptyMetadata(action));
  const [baseline, setBaseline] = createSignal("");
  const [pending, setPending] = createSignal<MetadataCommand | null>(null);
  const [saved, setSaved] = createSignal(false);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [storageChanged, setStorageChanged] = createSignal(false);
  const [categoriesChanged, setCategoriesChanged] = createSignal(false);
  const signature = createMemo(() => JSON.stringify(patch()));
  const dirty = () => Boolean(pending()) || Boolean(context() && signature() !== baseline());
  const locked = () => operation.busy() || pending() !== null;
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await onCommitted();
    } catch {
      setRefreshFailed(true);
    }
  };
  return {
    context,
    patch,
    dirty,
    saved,
    refreshFailed,
    categoriesChanged,
    storageChanged,
    pending,
    locked,
    busy: operation.busy,
    error: operation.error,
    ready: () =>
      Boolean(
        context() &&
        metadataAllowed(context()!, action) &&
        toMetadataPatch(patch(), context()!.currency, context()!.storage.revision)
      ) &&
      !operation.busy() &&
      (!operation.error() || Boolean(pending())) &&
      (!saved() || dirty()),
    update: (next: MetadataDraft) => {
      if (locked() || !context() || next.action !== action) return;
      setPatch(
        next.action === "category" ? { ...next, categories: [...new Set(next.categories)].sort() } : next
      );
      setSaved(false);
    },
    load: () =>
      operation.runAction(async () => {
        if (pending()) return;
        const next = await unwrap(bridge.getMetadataContext(request));
        if (!context() || (action === "storage" && context()!.stockEditable !== next.stockEditable)) {
          const initial = initialMetadata(next, action);
          setPatch(initial);
          setBaseline(JSON.stringify(initial));
        } else {
          const previous = patch();
          if (
            previous.action === "storage" &&
            previous.containerId &&
            !next.storage.containers.some((row) => row.id === previous.containerId)
          ) {
            setPatch({ ...previous, containerId: undefined });
            setStorageChanged(true);
          }
          if (previous.action === "category") {
            const allowed = new Set(next.catalog.entries.map((entry) => entry.id));
            const kept = previous.categories.filter((id) => allowed.has(id));
            setCategoriesChanged(kept.length !== previous.categories.length);
            setPatch({ ...previous, categories: kept });
          }
        }
        setContext(next);
        setSaved(false);
      }),
    save: () =>
      operation.runAction(async () => {
        const current = context();
        if (!current || (saved() && !dirty())) return;
        const parsed = toMetadataPatch(patch(), current.currency, current.storage.revision);
        if (!pending() && (!parsed || !metadataAllowed(current, action))) return;
        const command = pending() ?? {
          operationId: crypto.randomUUID(),
          group: request.group,
          targets: current.targets.map(({ id, revision }) => ({ id, revision })),
          catalogRevision: current.catalog.revision,
          patch: structuredClone(parsed!)
        };
        setPending(command);
        let result: MetadataContext;
        try {
          result = await unwrap(bridge.applyMetadata(command));
        } catch (error) {
          if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) setPending(null);
          throw error;
        }
        setContext(result);
        setPending(null);
        setBaseline(signature());
        setSaved(true);
        setCategoriesChanged(false);
        setStorageChanged(false);
        await refresh();
      }),
    refresh: () => operation.runAction(refresh)
  };
}
