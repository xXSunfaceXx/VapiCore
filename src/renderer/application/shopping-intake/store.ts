import { batch, createSignal, createMemo, onCleanup } from "solid-js";
import type { PrepareDrawerClose } from "../../drawer-state";
import { createStore } from "solid-js/store";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  ShoppingIntakeContext,
  ShoppingIntakeCommand,
  ShoppingIntakeResult
} from "../../../shared/application/shopping-intake-contract";
import { isUncertainErrorCode, createOperation, unwrap, ApplicationError } from "../operation";
import { packageDraft, packageValues, type PackageDraft } from "../packages/model";
import { parseBulkDecimal } from "../metadata/model";
import { newIntakeDraft, prepareIntake, type IntakeDraft } from "./model";
export function createIntakeStore(
  bridge: ProfileBridge,
  selection: readonly string[],
  refreshLists: () => Promise<void>
) {
  const ids = [...new Set(selection)];
  const read = createOperation(),
    write = createOperation();
  const [index, setIndex] = createSignal(0);
  const [contexts, setContexts] = createSignal<Record<string, ShoppingIntakeContext>>({});
  const [state, setState] = createStore<{ drafts: Record<string, IntakeDraft> }>({ drafts: {} });
  const [completed, setCompleted] = createSignal<Record<string, ShoppingIntakeResult>>({});
  const [pending, setPending] = createSignal<ShoppingIntakeCommand | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [reviewByOwner, setReviewByOwner] = createSignal<Record<string, boolean>>({});
  const touchedPackages = new Set<string>();
  const [needsReload, setNeedsReload] = createSignal<Record<string, boolean>>({});
  const [priceEdited, setPriceEdited] = createSignal<Record<string, boolean>>({});
  const [appliedCount, setAppliedCount] = createSignal(0);
  const [result, setResult] = createSignal<ShoppingIntakeResult | null>(null);
  const [transition, setTransition] = createSignal<{
    index: number;
    fieldsDisabled: boolean;
    refreshDisabled: boolean;
  } | null>(null);
  const requestedIndex = () => transition()?.index ?? null;
  const switching = () => transition() !== null;
  let retryIndex: number | null = null;
  let disposed = false;
  let nextPriceEnabled = false;
  let queue: ShoppingIntakeCommand[] = [];
  const id = () => ids[index()]!;
  const context = () => contexts()[id()] ?? null;
  const review = () => Boolean(reviewByOwner()[id()]);
  const draft = () => state.drafts[id()];
  const done = () => Boolean(completed()[id()]);
  const locked = () => read.busy() || write.busy() || Boolean(pending());
  const disabled = () => switching() || locked() || done() || !context() || Boolean(read.error());
  // The form is inert during a switch. Keep the current controls painted until the new owner is ready.
  const controlsDisabled = () => transition()?.fieldsDisabled ?? disabled();
  const refreshDisabled = () => transition()?.refreshDisabled ?? (locked() || done());
  const requestOwner = (index: number) => {
    setTransition({ index, fieldsDisabled: controlsDisabled(), refreshDisabled: refreshDisabled() });
  };
  const changed = (ownerId: string) => {
    if (completed()[ownerId]) return false;
    const value = state.drafts[ownerId];
    return Boolean(
      value &&
      (value.delta.trim() ||
        value.rows.length ||
        (value.priceEnabled && value.cost.trim() && priceEdited()[ownerId]))
    );
  };
  const dirty = () => ids.some(changed);
  const prepared = createMemo(() => (draft() && context() ? prepareIntake(draft()!, context()!) : null));
  const candidates = createMemo(() =>
    ids.flatMap((ownerId) => {
      if (completed()[ownerId] || needsReload()[ownerId] || !changed(ownerId)) return [];
      const value = contexts()[ownerId];
      const command = value ? prepareIntake(state.drafts[ownerId]!, value) : null;
      if (!command || (command.change.mode === "price" && !priceEdited()[ownerId])) return [];
      return [command];
    })
  );
  const ready = () => !locked() && !read.error() && candidates().length > 0;
  const invalid = () => !disabled() && !needsReload()[id()] && changed(id()) && !prepared();
  const priceAllowed = () =>
    Boolean(context()?.packageManagementEnabled) || (parseBulkDecimal(draft()?.delta ?? "") ?? 0) >= 0;
  const load = async (next = retryIndex ?? index()) => {
    if (disposed || locked() || next < 0 || next >= ids.length) return;
    const ownerId = ids[next]!;
    write.clearError();
    if (completed()[ownerId]) {
      read.clearError();
      retryIndex = null;
      setIndex(next);
      return;
    }
    await read.runAction(async () => {
      retryIndex = next;
      const current = await unwrap(bridge.getShoppingIntakeContext({ id: ownerId }));
      if (disposed || (switching() && next !== requestedIndex())) return;
      const old = contexts()[ownerId];
      batch(() => {
        if (changed(ownerId) && (needsReload()[ownerId] || (old && old.revision !== current.revision)))
          setReviewByOwner((previous) => ({ ...previous, [ownerId]: true }));
        setContexts((previous) => ({ ...previous, [ownerId]: current }));
        if (!state.drafts[ownerId])
          setState("drafts", ownerId, { ...newIntakeDraft(current), priceEnabled: nextPriceEnabled });
        setNeedsReload((previous) => ({ ...previous, [ownerId]: false }));
        setIndex(next);
        retryIndex = null;
      });
    });
  };
  const update = (patch: Partial<Omit<IntakeDraft, "rows">>) => {
    if (disabled()) return;
    if (patch.priceEnabled !== undefined) nextPriceEnabled = patch.priceEnabled;
    if (patch.priceEnabled === true || patch.cost !== undefined || patch.volume !== undefined)
      setPriceEdited((previous) => ({ ...previous, [id()]: true }));
    setState("drafts", id(), {
      ...patch,
      ...(patch.delta !== undefined && (parseBulkDecimal(patch.delta) ?? 0) < 0
        ? { priceEnabled: false }
        : {})
    });
  };
  const updateRow = (rowId: string, patch: Partial<PackageDraft>) => {
    if (disabled()) return;
    const position = draft()?.rows.findIndex((row) => row.id === rowId) ?? -1;
    if (position >= 0) {
      touchedPackages.add(rowId);
      setState("drafts", id(), "rows", position, patch);
    }
  };
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await refreshLists();
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const execute = async (command: ShoppingIntakeCommand) => {
    setPending(command);
    try {
      const value = await unwrap(bridge.commitShoppingIntake(command));
      if (disposed) return;
      setPending(null);
      setResult(value);
      setCompleted((previous) => ({ ...previous, [command.id]: value }));
      setAppliedCount((count) => count + 1);
      setContexts((previous) => ({
        ...previous,
        [command.id]: { ...previous[command.id]!, stockMl: value.stockMl }
      }));
      // For a guided move, keep the just-booked bottle visible until the next owner arrives.
      if (!switching()) setState("drafts", command.id, newIntakeDraft(contexts()[command.id]!));
      setPriceEdited((previous) => ({ ...previous, [command.id]: false }));
      setReviewByOwner((previous) => ({ ...previous, [command.id]: false }));
    } catch (error) {
      if (disposed) throw error;
      setIndex(ids.indexOf(command.id));
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setNeedsReload((previous) => ({ ...previous, [command.id]: true }));
        queue = [];
      }
      throw error;
    }
  };
  const advance = async () => {
    if (pending() || write.error() || !done()) return;
    const next = ids.findIndex((ownerId) => !completed()[ownerId]);
    if (next >= 0) await load(next);
  };
  const executeBatch = async () => {
    const before = appliedCount();
    try {
      while (queue.length && !disposed) {
        const command = queue[0]!;
        await execute(command);
        if (disposed) return;
        queue.shift();
        setIndex(ids.indexOf(command.id));
      }
    } finally {
      // A reread failure must never replay a confirmed purchase.
      if (!disposed && appliedCount() > before) await refresh();
    }
  };
  const finishPackages = async (explicit = false) => {
    if (locked() || disposed) return false;
    if (!context()?.packageManagementEnabled || !changed(id())) return true;
    if (needsReload()[id()] || (review() && !explicit) || read.error()) return false;
    const command = prepared();
    if (!command) return false;
    // The plus button only opens a draft. Leaving an untouched default bottle must not buy it.
    if (!explicit && draft()!.rows.some((row) => !touchedPackages.has(row.id))) return false;
    queue = [{ ...command, operationId: crypto.randomUUID() }];
    setAppliedCount(0);
    setResult(null);
    await write.runAction(executeBatch);
    return !disposed && !write.error() && done();
  };
  let departure: Promise<void> | null = null;
  const finishAndNavigate = async (explicit: boolean) => {
    const ownerId = id();
    try {
      if (locked()) return;
      if (context()?.packageManagementEnabled) {
        if (!(await finishPackages(explicit)) || disposed) return;
        if (!switching()) await advance();
      }
      while (!disposed && requestedIndex() !== null) {
        const next = requestedIndex()!;
        await load(next);
        if (next === requestedIndex()) break;
      }
    } finally {
      if (!disposed && switching() && completed()[ownerId])
        setState("drafts", ownerId, newIntakeDraft(contexts()[ownerId]!));
    }
  };
  const leaveEntry = (next: number | null, explicit = false) => {
    if (next !== null) {
      if (next < 0 || next >= ids.length || (!switching() && locked())) return;
      requestOwner(next);
    } else if (!departure && context()?.packageManagementEnabled && changed(id()) && prepared()) {
      // Finishing the entry automatically advances after the purchase is confirmed.
      const following = ids.findIndex((ownerId) => ownerId !== id() && !completed()[ownerId]);
      if (following >= 0) requestOwner(following);
    }
    if (!departure)
      departure = finishAndNavigate(explicit).finally(() => {
        setTransition(null);
        departure = null;
      });
    return departure;
  };
  const prepareClose: PrepareDrawerClose = async () => {
    if (departure) await departure;
    if (disposed || pending() || write.busy()) return "blocked";
    if (!dirty()) return true;
    const saved = await finishPackages();
    if (locked() || write.error() || read.error() || review() || needsReload()[id()] || disposed)
      return "blocked";
    return saved && !dirty();
  };
  onCleanup(() => {
    disposed = true;
  });
  return {
    count: ids.length,
    index,
    navigationIndex: () => requestedIndex() ?? index(),
    switching,
    controlsDisabled,
    refreshDisabled,
    context,
    draft,
    done,
    locked,
    disabled,
    dirty,
    ready,
    invalid,
    priceAllowed,
    review,
    result,
    appliedCount,
    pending,
    refreshFailed,
    error: write.error,
    readError: read.error,
    loading: read.busy,
    busy: write.busy,
    load,
    move: (next: number) => leaveEntry(next),
    finishEntry: (explicit = false) => leaveEntry(null, explicit),
    prepareClose,
    update,
    updateRow,
    rows: () => draft()?.rows ?? [],
    valid: (row: PackageDraft) =>
      packageValues(row).success &&
      (!row.storage_container_id ||
        Boolean(
          context()?.storage.containers.some((container) => container.id === row.storage_container_id)
        )),
    add: () => {
      if (disabled() || !context()?.packageManagementEnabled || !draft() || draft()!.rows.length >= 500)
        return null;
      const rowId = "pkg:" + crypto.randomUUID();
      const container = context()!.storageContainerId;
      const entry = packageDraft(
        {
          id: rowId,
          label: "",
          capacity_ml: 10,
          remaining_ml: 10,
          storage_container_id: container,
          storage_position: container ? context()!.storagePosition : null
        },
        false
      );
      setState("drafts", id(), "rows", draft()!.rows.length, entry);
      return rowId;
    },
    remove: (rowId: string) => {
      if (!disabled()) setState("drafts", id(), "rows", (rows) => rows.filter((row) => row.id !== rowId));
    },
    commit: async () => {
      if (!ready()) return;
      queue = candidates().map((command) => ({ ...command, operationId: crypto.randomUUID() }));
      setAppliedCount(0);
      setResult(null);
      await write.runAction(executeBatch);
      await advance();
    },
    retry: async () => {
      if ((locked() && !pending()) || write.busy()) return;
      const command = pending();
      if (!command) return;
      await write.runAction(executeBatch);
      await advance();
    },
    refresh: () => write.runAction(refresh)
  };
}
export type IntakeStore = ReturnType<typeof createIntakeStore>;
