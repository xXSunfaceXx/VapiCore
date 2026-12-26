import { batch, createMemo, createSignal, mapArray, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { PrepareDrawerClose } from "../../drawer-state";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  PackageBatchCommand,
  PackageCommand,
  PackageContext,
  PackageEntry,
  PackageSelection
} from "../../../shared/application/packages-contract";
import {
  isUncertainErrorCode,
  ApplicationError,
  createOperation,
  createCommittedRefresh,
  unwrap
} from "../operation";
import { mergePackageDrafts, packageChanged, packageDraft, packageValues, type PackageDraft } from "./model";
export function createPackageStore(
  bridge: ProfileBridge,
  selection: PackageSelection,
  onCommitted: () => Promise<void>
) {
  const targets = { group: selection.group, ids: [...selection.ids] };
  const [drafts, setDrafts] = createSignal(
    new Map<string, { revision: string; baseline: ReadonlyMap<string, PackageEntry>; rows: PackageDraft[] }>()
  );
  const operation = createOperation();
  const [index, setIndex] = createSignal(0);
  const [requestedIndex, setRequestedIndex] = createSignal<number | null>(null);
  const switchingOwner = () => requestedIndex() !== null;
  const navigationIndex = () => requestedIndex() ?? index();
  const [context, setContext] = createSignal<PackageContext | null>(null);
  const [rows, setRows] = createStore<PackageDraft[]>([]);
  const [pending, setPending] = createSignal<PackageCommand | PackageBatchCommand | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [review, setReview] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  // Acknowledged batch edits need a fresh owner revision before another write.
  let acknowledged: PackageEntry[] = [];
  const [savingEdits, setSavingEdits] = createSignal(false);
  let saving: Promise<void> | undefined;
  const [timer, setTimer] = createSignal<ReturnType<typeof setTimeout>>();
  let disposed = false;
  const pause = () => {
    clearTimeout(timer());
    setTimer(undefined);
  };
  onCleanup(() => {
    disposed = true;
    pause();
  });
  const baseline = createMemo(() => new Map(context()?.packages.map((entry) => [entry.id, entry])));
  const locations = createMemo(() => new Set(context()?.storage.containers.map((entry) => entry.id)));
  const rowIndex = createMemo(() => new Map(rows.map((row, i) => [row.id, i])));
  const missing = (row: PackageDraft) => row.persisted && !baseline().has(row.id);
  // Only the edited row needs parsing again between confirmed context revisions.
  const checks = createMemo(
    mapArray(
      () => rows,
      (row) => {
        const check = createMemo(() => {
          const values = packageValues(row).data;
          const available =
            context()?.enabled &&
            !missing(row) &&
            (!row.storage_container_id || locations().has(row.storage_container_id));
          return {
            changed: packageChanged(values, baseline().get(row.id)),
            entry: available ? values : undefined
          };
        });
        return check;
      }
    )
  );
  const currentDirty = createMemo(() => checks().some((check) => check().changed));
  const hasSavableChanges = () => checks().some((check) => check().changed && check().entry);
  // An owner is cached only while it has unsaved entries. Its copy is immutable until reopened.
  const dirty = createMemo(() => Boolean(pending()) || currentDirty() || drafts().size > 0);
  const invalid = createMemo(() => checks().some((check) => !check().entry));
  const valid = (row: PackageDraft) => {
    const index = rowIndex().get(row.id);
    return index !== undefined && Boolean(checks()[index]?.().entry);
  };
  const locked = () => operation.busy() || Boolean(pending());
  const fieldsLocked = () =>
    switchingOwner() ||
    loading() ||
    !context()?.enabled ||
    Boolean((pending() || acknowledged.length) && !operation.busy());
  const accept = (
    next: PackageContext,
    previous: ReadonlyMap<string, PackageEntry> | undefined,
    deleted?: string,
    edits?: PackageEntry[],
    local: readonly PackageDraft[] = rows
  ) => {
    batch(() => {
      setRows(reconcile(mergePackageDrafts(next, previous, local, deleted, edits), { key: "id" }));
      setContext(next);
    });
  };
  const { refresh, refreshFailed } = createCommittedRefresh(onCommitted, () => disposed);
  const read = (id: string) => unwrap(bridge.getPackageContext({ group: targets.group, id }));
  const execute = async (command: PackageCommand | PackageBatchCommand) => {
    setPending(command);
    try {
      if ("owners" in command) {
        await unwrap(bridge.changePackages(command));
        if (disposed) return;
        const owner = command.owners[0]!;
        acknowledged = owner.changes.map((change) => change.entry);
        setPending(null);
        const next = await read(owner.id);
        if (disposed) return;
        accept(next, baseline(), undefined, acknowledged);
        acknowledged = [];
      } else {
        const next = await unwrap(bridge.changePackage(command));
        if (disposed) return;
        const change = command.change;
        accept(
          next,
          baseline(),
          change.action === "delete" ? change.id : undefined,
          "entry" in change ? [change.entry] : []
        );
        setPending(null);
      }
      setSaved(true);
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code))
        setPending(null);
      throw error;
    }
  };
  const schedule = () => {
    if (disposed || operation.error() || review() || pending() || acknowledged.length) return pause();
    clearTimeout(timer());
    setTimer(
      setTimeout(() => {
        void flush();
        setTimer(undefined);
      }, 280)
    );
  };
  const nextCommand = (owner: PackageContext): PackageCommand | PackageBatchCommand | null => {
    const changes: PackageBatchCommand["owners"][number]["changes"] = [];
    for (const check of checks()) {
      const { changed, entry } = check();
      if (!changed || !entry) continue;
      changes.push({ action: baseline().has(entry.id) ? "update" : "add", entry });
      if (targets.ids.length === 1) break;
    }
    if (!changes.length) return null;
    const { group, id } = owner.owner;
    const revision = owner.revision;
    const operationId = crypto.randomUUID();
    return targets.ids.length === 1
      ? { operationId, owner: { group, id }, revision, change: changes[0]! }
      : { operationId, group, owners: [{ id, revision, changes }] };
  };
  const writeChanges = async () => {
    pause();
    let committed = false;
    try {
      while (!disposed && context()?.enabled) {
        const command = pending() ?? nextCommand(context()!);
        if (!command) break;
        await execute(command);
        committed = true;
      }
    } finally {
      if ((committed || acknowledged.length > 0) && !disposed) await refresh();
    }
  };
  const flush = async (confirmReview = false) => {
    if (saving) return saving;
    if (
      disposed ||
      operation.busy() ||
      loading() ||
      !context()?.enabled ||
      acknowledged.length ||
      (review() && !confirmReview)
    )
      return;
    if (confirmReview) setReview(false);
    setSavingEdits(true);
    saving = operation.runAction(writeChanges);
    try {
      await saving;
    } finally {
      saving = undefined;
      setSavingEdits(false);
    }
    if (!disposed && !operation.error() && hasSavableChanges()) schedule();
  };
  const prepareClose: PrepareDrawerClose = async () => {
    if (saving) await saving;
    if (!disposed && !locked() && !operation.error() && !review() && currentDirty()) await flush();
    if (disposed || locked() || acknowledged.length || (dirty() && (operation.error() || review())))
      return "blocked";
    return !dirty();
  };
  const load = async (nextIndex?: number) => {
    const target = nextIndex ?? index();
    if (disposed || target < 0 || target >= targets.ids.length) return;
    if (switchingOwner()) {
      if (nextIndex !== undefined) setRequestedIndex(target);
      return;
    }
    const switching = target !== index();
    if (
      (locked() && !(switching && saving)) ||
      (switching && (review() || operation.error() || (acknowledged.length && !saving)))
    )
      return;
    if (switching) setRequestedIndex(target);
    try {
      if (saving) {
        await saving;
        if (disposed || locked() || operation.error() || acknowledged.length) return;
      }
      await operation.runAction(async () => {
        pause();
        setLoading(true);
        try {
          if (switching && currentDirty()) await writeChanges();
          if (disposed) return;
          let destination = navigationIndex();
          let next = await read(targets.ids[destination]!);
          while (!disposed && destination !== navigationIndex()) {
            destination = navigationIndex();
            next = await read(targets.ids[destination]!);
          }
          if (disposed) return;
          const changedOwner = destination !== index();
          const cached = new Map(drafts());
          if (changedOwner && context() && currentDirty())
            cached.set(targets.ids[index()]!, {
              revision: context()!.revision,
              baseline: baseline(),
              rows: rows.map((row) => ({ ...row }))
            });
          const nextId = targets.ids[destination]!;
          const draft = cached.get(nextId);
          const previous = changedOwner ? draft?.baseline : baseline();
          const previousRevision = changedOwner ? draft?.revision : context()?.revision;
          cached.delete(nextId);
          batch(() => {
            setIndex(destination);
            setDrafts(cached);
            const recovering = acknowledged.length > 0;
            accept(next, previous, undefined, acknowledged, changedOwner ? (draft?.rows ?? []) : rows);
            acknowledged = [];
            setReview(currentDirty() && !recovering && (!changedOwner || previousRevision !== next.revision));
            setSaved(recovering);
          });
        } finally {
          if (!disposed) setLoading(false);
        }
      });
    } finally {
      if (switching) setRequestedIndex(null);
    }
    if (!operation.error() && currentDirty()) schedule();
  };
  const act = async (action: "delete", id: string) => {
    if (disposed || locked() || acknowledged.length || !context()?.enabled) return;
    await operation.runAction(async () => {
      pause();
      if (!rowIndex().has(id)) return;
      if (!baseline().has(id))
        setRows(
          reconcile(
            rows.filter((entry) => entry.id !== id),
            { key: "id" }
          )
        );
      else {
        await execute({
          operationId: crypto.randomUUID(),
          owner: { group: targets.group, id: targets.ids[index()]! },
          revision: context()!.revision,
          change: { action, id }
        });
        await refresh();
      }
    });
    if (!operation.error() && dirty()) schedule();
  };
  const reorderAvailable = () =>
    !disposed &&
    !review() &&
    !acknowledged.length &&
    Boolean(context()?.enabled) &&
    !currentDirty() &&
    rows.length > 1;
  const canReorder = () => reorderAvailable() && !locked() && !loading();
  const reorder = async (ids: readonly string[]) => {
    if (!canReorder()) return;
    const known = new Set(rows.map((row) => row.id));
    if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id)))
      return;
    if (ids.every((id, index) => rows[index]?.id === id)) return;
    await operation.runAction(async () => {
      pause();
      await execute({
        operationId: crypto.randomUUID(),
        owner: { group: targets.group, id: targets.ids[index()]! },
        revision: context()!.revision,
        change: { action: "reorder", ids: [...ids] }
      });
      await refresh();
    });
  };
  return {
    context,
    rows,
    index,
    switchingOwner,
    savingEdits,
    navigationIndex,
    reorderAvailable,
    count: targets.ids.length,
    prepareClose,
    autosaveQueued: () => timer() !== undefined && hasSavableChanges(),
    dirty,
    currentDirty,
    missing,
    valid,
    invalid,
    locked,
    fieldsLocked,
    pending,
    review,
    saved,
    refreshFailed,
    busy: operation.busy,
    error: operation.error,
    load,
    flush: () => flush(true),
    pause,
    resume: schedule,
    refresh: () => operation.runAction(refresh),
    act,
    canReorder,
    reorder,
    add: () => {
      if (
        disposed ||
        locked() ||
        acknowledged.length ||
        !context()?.enabled ||
        review() ||
        rows.length >= 10000
      )
        return;
      const amount = targets.group === "ingredients" ? 10 : 100;
      const entry = packageDraft(
        {
          id: "pkg:" + crypto.randomUUID(),
          label: "",
          capacity_ml: amount,
          remaining_ml: amount,
          storage_container_id: context()?.owner.defaultContainerId ?? null,
          storage_position: context()?.owner.defaultPosition ?? null
        },
        false
      );
      setRows(rows.length, entry);
      setSaved(false);
      schedule();
      return entry.id;
    },
    update: (
      id: string,
      patch: Partial<
        Pick<
          PackageDraft,
          "label" | "capacityInput" | "remainingInput" | "storage_container_id" | "storage_position"
        >
      >
    ) => {
      if (disposed || fieldsLocked()) return;
      const current = rowIndex().get(id);
      if (current === undefined) return;
      setRows(current, patch);
      setSaved(false);
      schedule();
    }
  };
}
export type PackageStore = ReturnType<typeof createPackageStore>;
