import { createMemo, createSignal, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import {
  storageEditSchema,
  type StorageCommit,
  type StorageContext,
  type StorageEdit
} from "../../../shared/application/storage-contract";
import { applyStorageReceipt } from "./receipt";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
export type StorageDraft = StorageEdit & { persisted: boolean; count: number };
const containerPalette = [
  "#3B82F6",
  "#E47736",
  "#129780",
  "#AB62D6",
  "#D14F67",
  "#C69F2E",
  "#3689A5",
  "#7F9C43",
  "#C26F9D",
  "#7A6AC8",
  "#9B704D",
  "#657B8C"
];

function nextContainerColor(rows: readonly StorageDraft[]) {
  const used = new Set(rows.map((row) => row.color.toUpperCase()));
  const available = containerPalette.find((color) => !used.has(color));
  if (available) return available;
  // An odd stride visits every 24-bit RGB value before repeating.
  for (let rgb = 0x52a785; ; rgb = (rgb + 0x9e3779) & 0xffffff) {
    const color = "#" + rgb.toString(16).toUpperCase().padStart(6, "0");
    if (!used.has(color)) return color;
  }
}

const signature = (row: StorageEdit) =>
  JSON.stringify([
    row.name.trim(),
    row.code.trim().toUpperCase(),
    row.color.toUpperCase(),
    row.text_color?.toUpperCase() ?? null
  ]);
const count = (row: StorageContext["containers"][number]) =>
  row.ingredient_count + row.shopping_count + (row.recipe_count ?? 0) + (row.liquid_count ?? 0);
export function createStorageStore(
  bridge: ProfileBridge,
  onCommitted: (assignmentsChanged: boolean) => Promise<void>
) {
  const operation = createOperation();
  const [context, setContext] = createSignal<StorageContext | null>(null);
  const [rows, setRows] = createStore<StorageDraft[]>([]);
  const [pending, setPending] = createSignal<StorageCommit | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  let disposed = false;
  let assignmentsChanged = false;
  const [timer, setTimer] = createSignal<ReturnType<typeof setTimeout>>();
  const cancelTimer = () => {
    clearTimeout(timer());
    setTimer(undefined);
  };
  const schedule = () => {
    clearTimeout(timer());
    setTimer(
      setTimeout(() => {
        void flush();
        setTimer(undefined);
      }, 280)
    );
  };
  onCleanup(() => {
    disposed = true;
    cancelTimer();
  });
  const changed = (row: StorageDraft, baseline = context()) => {
    const previous = baseline?.containers.find((entry) => entry.id === row.id);
    return previous
      ? signature(row) !== signature(previous)
      : row.persisted || Boolean(row.name.trim() || row.code.trim());
  };
  const dirty = createMemo(() => Boolean(pending()) || rows.some((row) => changed(row)));
  const missing = (row: StorageDraft) =>
    row.persisted && !context()?.containers.some((entry) => entry.id === row.id);
  const duplicateCode = (row: StorageDraft) =>
    rows.some(
      (other) => other.id !== row.id && other.code.trim().toUpperCase() === row.code.trim().toUpperCase()
    );
  const valid = (row: StorageDraft) =>
    storageEditSchema.safeParse(rowValues(row)).success && !missing(row) && !duplicateCode(row);
  const savable = (row: StorageDraft) => changed(row) && valid(row);
  const locked = () => operation.busy() || pending() !== null || refreshFailed();
  const fieldsLocked = () =>
    loading() || !context() || refreshFailed() || Boolean(pending() && !operation.busy());
  const accept = (next: StorageContext, previous = context()) => {
    const incoming: StorageDraft[] = next.containers.map((row) => {
      const draft = rows.find((entry) => entry.id === row.id);
      return draft && (changed(draft, previous) || signature(draft) === signature(row))
        ? { ...draft, count: count(row) }
        : { ...rowValues(row), persisted: true, count: count(row) };
    });
    for (const row of rows)
      if (!next.containers.some((entry) => entry.id === row.id) && (!row.persisted || changed(row, previous)))
        incoming.push({ ...row });
    setContext(next);
    const remaining = new Map(incoming.map((row) => [row.id, row]));
    const ordered = rows.flatMap((row) => {
      const entry = remaining.get(row.id);
      remaining.delete(row.id);
      return entry ? [entry] : [];
    });
    setRows(reconcile([...ordered, ...remaining.values()], { key: "id" }));
  };
  const refresh = async () => {
    if (disposed) return;
    setRefreshFailed(false);
    try {
      const next = await unwrap(bridge.getStorageContext());
      if (disposed) return;
      accept(next);
      await onCommitted(assignmentsChanged);
      assignmentsChanged = false;
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const execute = async (command: StorageCommit) => {
    setPending(command);
    try {
      const receipt = await unwrap(bridge.commitStorageChange(command));
      if (disposed) return;
      const next = applyStorageReceipt(context()!, command, receipt);
      setContext(next);
      setPending(null);
      setSaved(true);
      if (command.change.action === "delete") {
        assignmentsChanged = true;
        const id = command.change.id;
        setRows(
          reconcile(
            rows.filter((row) => row.id !== id),
            { key: "id" }
          )
        );
      } else {
        const id = command.change.container.id;
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) setRows(index, "persisted", true);
      }
      for (const row of next.containers) {
        const index = rows.findIndex((entry) => entry.id === row.id);
        if (index >= 0) setRows(index, "count", count(row));
      }
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code))
        setPending(null);
      throw error;
    }
  };
  const flush = async () => {
    if (disposed || refreshFailed()) return;
    await operation.runAction(async () => {
      cancelTimer();
      let committed = false;
      try {
        if (pending()) {
          await execute(pending()!);
          await refresh();
          if (disposed || refreshFailed()) return;
        }
        while (!disposed && context()) {
          const row = rows.find(savable);
          if (!row) break;
          await execute({
            version: 2,
            operationId: crypto.randomUUID(),
            revision: context()!.revision,
            change: { action: "save", container: storageEditSchema.parse(rowValues(row)) }
          });
          committed = true;
        }
      } finally {
        if (committed) await refresh();
      }
    });
    if (!disposed && !refreshFailed() && !operation.error() && !pending() && rows.some(savable)) schedule();
  };
  return {
    rows,
    context,
    dirty,
    autosaveQueued: () => timer() !== undefined && rows.some(savable),
    locked,
    fieldsLocked,
    pending,
    refreshFailed,
    saved,
    missing,
    duplicateCode,
    valid,
    busy: operation.busy,
    error: operation.error,
    load: () =>
      operation.runAction(async () => {
        if (pending()) return;
        cancelTimer();
        setLoading(true);
        try {
          const previous = context();
          const next = await unwrap(bridge.getStorageContext());
          if (disposed) return;
          accept(next, previous);
          setRefreshFailed(false);
          setSaved(false);
        } finally {
          if (!disposed) setLoading(false);
        }
      }),
    add: () => {
      if (disposed || locked() || !context()) return;
      const id = "storage:" + crypto.randomUUID();
      setRows(rows.length, {
        id,
        name: "",
        code: "",
        color: nextContainerColor(rows),
        persisted: false,
        count: 0
      });
      setSaved(false);
      return id;
    },
    update: (id: string, patch: Partial<Omit<StorageEdit, "id">>) => {
      if (fieldsLocked() || disposed) return;
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) return;
      setRows(index, patch);
      setSaved(false);
      if (operation.error()) cancelTimer();
      else schedule();
    },
    remove: async (id: string) => {
      if (disposed || refreshFailed()) return;
      await operation.runAction(async () => {
        cancelTimer();
        if (pending()) return;
        const row = rows.find((entry) => entry.id === id);
        if (!row) return;
        if (!context()?.containers.some((entry) => entry.id === id)) {
          setRows(
            reconcile(
              rows.filter((entry) => entry.id !== id),
              { key: "id" }
            )
          );
          return;
        }
        await execute({
          version: 2,
          operationId: crypto.randomUUID(),
          revision: context()!.revision,
          change: { action: "delete", id }
        });
        await refresh();
      });
      if (!disposed && !refreshFailed() && !operation.error() && dirty() && !pending()) schedule();
    },
    flush,
    refresh: () => operation.runAction(refresh)
  };
}
const rowValues = (row: StorageEdit): StorageEdit => ({
  id: row.id,
  name: row.name,
  code: row.code,
  color: row.color,
  text_color: row.text_color ?? null
});
