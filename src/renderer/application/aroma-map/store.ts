import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { createEffect, createSignal, on, onCleanup, untrack } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import {
  aromaMapSelectionSchema,
  aromaMapFocusIds,
  aromaMapGraphRequiresRelease,
  type AromaMapResult,
  type AromaMapSelection,
  type AromaMapChoices,
  type AromaMapDetails,
  type AromaTableResult,
  type AromaTableRequest
} from "../../../shared/application/aroma-map-contract";
import { ApplicationError, unwrap } from "../operation";

type Bridge = Pick<
  ProfileBridge,
  | "queryAromaMap"
  | "queryAromaTable"
  | "cancelAromaMap"
  | "releaseAromaMap"
  | "getAromaMapChoices"
  | "queryAromaMapDetails"
>;
type AromaMapGraphState = {
  mode?: "sphere" | "circle";
  positions: Map<string, { x: number; y: number; z: number }>;
  layoutKey?: string;
  viewport?: { zoom: number; pan: { x: number; y: number } };
};
export function createAromaMapStore(
  bridge: Bridge,
  active: () => boolean,
  enabled: () => boolean = () => true,
  excludedIds: () => readonly string[] = () => [],
  visible: () => boolean = active
) {
  const currentExclusions = () => [...new Set(excludedIds())].sort();
  const [selection, setSelection] = createSignal(
    aromaMapSelectionSchema.parse({ excludedIds: currentExclusions() })
  );
  const [state, setState] = createStore<{ result: AromaMapResult | null; table: AromaTableResult | null }>({
    result: null,
    table: null
  });
  const [view, setView] = createSignal<"graph" | "circle" | "table">("circle");
  const [tableQuery, setTableQuery] = createSignal<
    Pick<AromaTableRequest, "page" | "pageSize" | "sort" | "direction">
  >({ page: 1, pageSize: 50, sort: "recipes", direction: "desc" });
  const [detailPage, setDetailPage] = createSignal(1);
  const [choices, setChoices] = createSignal<AromaMapChoices | null>(null);
  const [details, setDetails] = createSignal<AromaMapDetails | null>(null);
  const [selectedNodes, setSelectedNodes] = createSignal<AromaMapChoices["rows"]>([]);
  const [loading, setLoading] = createSignal(false);
  const [detailLoading, setDetailLoading] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [confirmation, setConfirmation] = createSignal<Extract<
    AromaMapResult,
    { status: "confirmation" }
  > | null>(null);
  const graphState: AromaMapGraphState = { positions: new Map() };
  const [history, setHistory] = createSignal<
    Pick<AromaMapSelection, "focusId" | "combinationIds" | "selectedIds">[]
  >([]);
  let disposed = false,
    requested = false,
    dirty = false,
    choicesDirty = true;
  let generation = 0,
    detailGeneration = 0,
    choiceGeneration = 0;
  let requestId: string | null = null,
    warningRequestId: string | null = null,
    timer: ReturnType<typeof setTimeout> | undefined;
  const ready = () => (state.result?.status === "ready" ? state.result : null);
  const readyTable = () => (state.table?.status === "ready" ? state.table : null);
  const currentData = () => (view() === "table" ? readyTable() : ready());
  const nodeById = (id: string) =>
    ready()?.nodes.find((node) => node.id === id) ??
    readyTable()?.rows.find((node) => node.id === id) ??
    readyTable()?.focusNodes?.find((node) => node.id === id) ??
    (readyTable()?.focus?.id === id ? readyTable()?.focus : undefined) ??
    choices()?.rows.find((node) => node.id === id) ??
    selectedNodes().find((node) => node.id === id);
  let releasePending: Promise<void> | null = null;
  let rollbackSelection: AromaMapSelection | null = null;
  const release = () => {
    const pending = bridge.releaseAromaMap().then(
      () => undefined,
      () => undefined
    );
    releasePending = pending;
    void pending.then(() => {
      if (releasePending === pending) releasePending = null;
    });
    return pending;
  };
  const dropData = () => {
    setState({ result: null, table: null });
    setDetails(null);
    graphState.positions.clear();
    graphState.mode = undefined;
    graphState.layoutKey = undefined;
    graphState.viewport = undefined;
  };
  const stop = () => {
    generation++;
    detailGeneration++;
    clearTimeout(timer);
    if (requestId) void bridge.cancelAromaMap({ requestId }).catch(() => {});
    if (warningRequestId) {
      void bridge.cancelAromaMap({ requestId: warningRequestId }).catch(() => {});
      warningRequestId = null;
      setConfirmation(null);
    }
    requestId = null;
    setLoading(false);
    setDetailLoading(false);
  };
  const loadChoices = async () => {
    if (!enabled() || !active() || !visible() || (!choicesDirty && choices())) return;
    const current = ++choiceGeneration;
    try {
      const result = await unwrap(bridge.getAromaMapChoices());
      if (!disposed && !visible() && result.releaseOnHide) {
        release();
        return;
      }
      if (!disposed && current === choiceGeneration && enabled()) {
        setChoices(result);
        choicesDirty = false;
      }
    } catch (caught) {
      if (!disposed && current === choiceGeneration)
        setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
    }
  };
  const loadDetails = async () => {
    const data = currentData();
    const selected = selection();
    if (
      !enabled() ||
      !active() ||
      !visible() ||
      !data ||
      loading() ||
      confirmation() ||
      !selected.selectedIds.length
    )
      return;
    const current = ++detailGeneration;
    setDetailLoading(true);
    try {
      const value = await unwrap(
        bridge.queryAromaMapDetails({
          selection: selected,
          view: view() === "table" ? "table" : "graph",
          page: detailPage(),
          pageSize: DRAWER_PAGE_SIZE
        })
      );
      if (disposed || current !== detailGeneration || !enabled() || !visible()) return;
      if (value.stale) {
        dirty = true;
        void run();
        return;
      }
      setDetails(value);
      setDetailPage(value.page);
    } catch (caught) {
      if (!disposed && current === detailGeneration)
        setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
    } finally {
      if (!disposed && current === detailGeneration) setDetailLoading(false);
    }
  };
  const run = async (token: string | null = null) => {
    if (disposed || !active() || !visible() || !enabled() || !requested) return;
    const confirmedRequestId = token ? warningRequestId : null;
    if (token) warningRequestId = null;
    stop();
    const current = generation;
    const id = crypto.randomUUID();
    requestId = id;
    const selected = { ...selection(), selectedIds: [] };
    setLoading(true);
    setError(null);
    setConfirmation(null);
    try {
      if (releasePending) await releasePending;
      if (disposed || current !== generation || !enabled() || !active() || !visible()) return;
      if (view() === "table") {
        const value = await unwrap(
          bridge.queryAromaTable({ requestId: id, selection: selected, ...tableQuery() })
        );
        if (disposed || current !== generation || !enabled() || !active() || !visible()) return;
        if (value.status === "ready") {
          setState("table", reconcile(value));
          setTableQuery((query) => ({ ...query, page: value.page, pageSize: value.pageSize }));
          dirty = false;
          rollbackSelection = null;
        } else if (value.status === "disabled") {
          setState("table", value);
          setDetails(null);
          setChoices(null);
        }
        return;
      }
      const value = await unwrap(
        bridge.queryAromaMap({ requestId: id, selection: selected, confirmation: token })
      );
      if (disposed || current !== generation || !enabled() || !active() || !visible()) return;
      if (value.status === "confirmation") {
        warningRequestId = id;
        setConfirmation(value);
      } else if (value.status === "ready") {
        setState("result", reconcile(value));
        dirty = false;
        rollbackSelection = null;
      } else if (value.status === "disabled") {
        setState("result", value);
        setDetails(null);
        setChoices(null);
      } else if (value.status === "cancelled" && token) setError("PROFILE_OPERATION_FAILED");
    } catch (caught) {
      if (!disposed && current === generation)
        setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
    } finally {
      if (confirmedRequestId) void bridge.cancelAromaMap({ requestId: confirmedRequestId }).catch(() => {});
      if (!disposed && current === generation) {
        requestId = null;
        setLoading(false);
        void loadDetails();
      }
    }
  };
  const schedule = () => {
    stop();
    dirty = true;
    setConfirmation(null);
    setDetails(null);
    setDetailPage(1);
    setLoading(requested && active() && enabled());
    timer = setTimeout(() => {
      if (requested) void run();
    }, 120);
  };
  const focusKey = (value: AromaMapSelection) => JSON.stringify([value.focusId, value.combinationIds]);
  const change = (patch: Partial<AromaMapSelection>) => {
    setHistory([]);
    setSelectedNodes([]);
    const next = aromaMapSelectionSchema.parse({
      ...selection(),
      ...patch,
      excludedIds: currentExclusions(),
      selectedIds: []
    });
    const focusChanged = focusKey(next) !== focusKey(selection());
    if (focusChanged) {
      if (currentData()) rollbackSelection = currentData()!.selection;
      if (currentData() || requestId || warningRequestId) release();
      dropData();
    }
    setTableQuery((query) => ({
      ...query,
      page: 1,
      ...(focusChanged ? { sort: "recipes" as const, direction: "desc" as const } : {})
    }));
    setSelection(next);
    if (aromaMapFocusIds(next).some((id) => next.excludedIds.includes(id))) {
      clear();
      return;
    }
    schedule();
  };
  const openIngredient = (id: string) => {
    if (!enabled()) return;
    if (currentExclusions().includes(id)) {
      clear();
      return;
    }
    requested = true;
    change({ focusId: id, combinationIds: [] });
  };
  const showAll = () => {
    if (!enabled()) return;
    requested = true;
    change({ focusId: null, combinationIds: [] });
  };
  const clear = () => {
    stop();
    const currentChoices = ++choiceGeneration;
    const released = release();
    requested = false;
    dirty = false;
    rollbackSelection = null;
    setConfirmation(null);
    setHistory([]);
    setSelectedNodes([]);
    setDetails(null);
    setError(null);
    dropData();
    setDetailPage(1);
    setTableQuery((query) => ({ ...query, page: 1 }));
    setSelection((value) => ({ ...value, focusId: null, combinationIds: [], selectedIds: [] }));
    if (choicesDirty)
      void released.then(() => {
        if (!disposed && choiceGeneration === currentChoices) void untrack(loadChoices);
      });
  };
  const setCombination = (ids: string[]) => {
    if (!enabled()) return false;
    const parsed = aromaMapSelectionSchema.safeParse({
      ...selection(),
      focusId: null,
      combinationIds: ids,
      selectedIds: []
    });
    if (!parsed.success) return false;
    const next = parsed.data.combinationIds;
    const excluded = new Set(currentExclusions());
    if (next.some((id) => excluded.has(id) || nodeById(id)?.kind !== "Flavor")) return false;
    if (!next.length) {
      clear();
      return true;
    }
    if (requested && focusKey(parsed.data) === focusKey(selection())) return true;
    requested = true;
    change({ focusId: null, combinationIds: next });
    return true;
  };
  const selectDetails = (
    ids: string[],
    focusId = selection().combinationIds.length ? null : ids.length === 1 ? ids[0]! : selection().focusId,
    combinationIds = selection().combinationIds
  ) => {
    detailGeneration++;
    setDetailLoading(false);
    setDetails(null);
    setDetailPage(1);
    const focusChanged = focusKey(selection()) !== JSON.stringify([focusId, combinationIds]);
    const excluded = currentExclusions();
    setSelectedNodes(
      ids
        .slice(0, 2)
        .filter((id) => !excluded.includes(id))
        .flatMap((id) => {
          const node = nodeById(id);
          return node
            ? [{ id: node.id, name: node.name, manufacturer: node.manufacturer, kind: node.kind }]
            : [];
        })
    );
    setSelection((value) =>
      aromaMapSelectionSchema.parse({
        ...value,
        excludedIds: excluded,
        focusId,
        combinationIds,
        selectedIds: ids.some((id) => excluded.includes(id)) ? [] : ids
      })
    );
    if (focusChanged) {
      if (currentData()) rollbackSelection = currentData()!.selection;
      if (currentData() || requestId || warningRequestId) release();
      dropData();
      requested = true;
      setTableQuery((query) => ({ ...query, page: 1, sort: "recipes", direction: "desc" }));
      schedule();
    } else void loadDetails();
  };
  createEffect(
    on(currentExclusions, (excluded) => {
      const previous = selection();
      if (JSON.stringify(previous.excludedIds) === JSON.stringify(excluded)) return;
      const focusExcluded = aromaMapFocusIds(previous).some((id) => excluded.includes(id));
      const selectedExcluded = previous.selectedIds.some((id) => excluded.includes(id));
      setSelection({ ...previous, excludedIds: excluded, selectedIds: [] });
      setHistory([]);
      setSelectedNodes([]);
      dropData();
      release();
      setTableQuery((query) => ({ ...query, page: 1 }));
      if (focusExcluded || (selectedExcluded && !aromaMapFocusIds(previous).length)) clear();
      else schedule();
    })
  );
  createEffect(
    on(
      () => [active(), enabled()] as const,
      ([visible, allowed]) => {
        if (!allowed) {
          clear();
          choiceGeneration++;
          setChoices(null);
          choicesDirty = true;
          return;
        }
        if (!visible) {
          stop();
          return;
        }
        void loadChoices();
        if (requested && (dirty || !currentData())) void run();
        else void loadDetails();
      }
    )
  );
  createEffect(
    on(visible, (shown, previous) => {
      if (shown || previous !== true) return;
      stop();
      choiceGeneration++;
      release();
      const data = ready();
      if (view() === "table" || (data && (data.releaseOnHide || aromaMapGraphRequiresRelease(data)))) {
        dropData();
        setError(null);
        dirty = requested;
      }
      if (choices()?.releaseOnHide) {
        setChoices(null);
        choicesDirty = true;
      }
    })
  );
  onCleanup(() => {
    disposed = true;
    stop();
    release();
    choiceGeneration++;
  });
  return {
    selection,
    result: () => (view() === "table" ? state.table : state.result),
    ready,
    readyTable,
    view,
    tableQuery,
    changeView: (next: "graph" | "circle" | "table") => {
      if (next === view() || !enabled()) return;
      if (next !== "table" && view() !== "table") {
        setView(next);
        return;
      }
      stop();
      release();
      dropData();
      setView(next);
      requested = true;
      setHistory([]);
      setSelectedNodes([]);
      setSelection((value) => ({ ...value, selectedIds: [] }));
      setTableQuery((query) => ({ ...query, page: 1 }));
      schedule();
    },
    changeTable: (patch: Partial<Pick<AromaTableRequest, "page" | "pageSize" | "sort" | "direction">>) => {
      setTableQuery((query) => ({ ...query, ...patch, page: patch.page ?? 1 }));
      if (view() === "table") schedule();
    },
    detailPage,
    setDetailPage: (page: number) => {
      if (!Number.isSafeInteger(page) || page < 1 || page === detailPage()) return;
      setDetailPage(page);
      void loadDetails();
    },
    nodeById,
    choices,
    details,
    loading,
    error,
    confirmation,
    pending: () => loading() || detailLoading(),
    change,
    openIngredient,
    setCombination,
    addToCombination: (id: string) => {
      const applied = setCombination([...new Set([...aromaMapFocusIds(selection()), id])]);
      if (applied) selectDetails([id]);
      return applied;
    },
    showAll,
    clear,
    confirm: () => {
      const value = confirmation();
      if (value) void run(value.token);
    },
    cancel: () => {
      stop();
      setConfirmation(null);
      const previous = ready();
      const previousSelection = previous?.selection ?? rollbackSelection;
      if (
        previousSelection &&
        JSON.stringify(previousSelection.excludedIds) === JSON.stringify(currentExclusions())
      ) {
        setSelection(aromaMapSelectionSchema.parse(previousSelection));
        dirty = !previous;
        setDetails(null);
        rollbackSelection = null;
        if (!previous) schedule();
      } else clear();
    },
    openDetails: (ids: string[]) => {
      const previous = selection().selectedIds;
      if (JSON.stringify(previous) === JSON.stringify(ids)) return;
      if (previous.length)
        setHistory((items) => [
          ...items.slice(-49),
          {
            focusId: selection().focusId,
            combinationIds: [...selection().combinationIds],
            selectedIds: [...previous]
          }
        ]);
      selectDetails(ids);
    },
    canGoBack: () => history().length > 0,
    back: () => {
      const previous = history().at(-1);
      if (previous) {
        setHistory((items) => items.slice(0, -1));
        selectDetails(previous.selectedIds, previous.focusId, previous.combinationIds);
      }
    },
    clearDetails: () => {
      setHistory([]);
      selectDetails([], selection().focusId);
    },
    refresh: () => {
      choicesDirty = true;
      dirty = true;
      if (active() && enabled()) {
        void loadChoices();
        if (requested) void run();
      }
    },
    focusIds: () => {
      const data = currentData();
      return data ? aromaMapFocusIds(data.selection) : [];
    },
    center: () => {
      const data = currentData();
      return data ? (aromaMapFocusIds(data.selection)[0] ?? null) : null;
    },
    setCenter: (id: string | null) => {
      if (id) openIngredient(id);
      else clear();
    },
    graphState
  };
}
export type AromaMapStore = ReturnType<typeof createAromaMapStore>;
