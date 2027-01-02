import { createSignal, onCleanup } from "solid-js";
import { stableRows } from "../../utils/stable-rows";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import type {
  CatalogQuery,
  CatalogResult,
  CatalogTarget,
  CatalogCandidate,
  CatalogAdd
} from "../../../shared/application/catalog-contract";
import { catalogEntryId } from "../../../shared/application/catalog-contract";
import type { ListActionCommand } from "../../../shared/application/list-actions-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
type ShoppingCommand = CatalogAdd | ListActionCommand;
export const CATALOG_DRAG_TYPE = "application/x-vapicore-catalog-entry";
export function createCatalogStore(bridge: ProfileBridge, refreshShopping: () => Promise<void>) {
  const [query, setQuery] = createSignal<CatalogQuery>({
    source: "atf",
    query: "",
    manufacturer: null,
    language: "de",
    limit: 50,
    offset: 0,
    sort: null
  });
  const [data, setData] = createSignal<CatalogResult | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [readError, setReadError] = createSignal<ProfileErrorCode | null>(null);
  const write = createOperation();
  const [pending, setPending] = createSignal<ShoppingCommand | null>(null);
  const [result, setResult] = createSignal<{ added: boolean } | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [drag, setDrag] = createSignal<string | null>(null);
  type ReadMode = "replace" | "append" | "refresh";
  let failedRead: ReadMode | null = null;
  let generation = 0;
  let active = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  const blocked = () => write.busy() || Boolean(pending());
  const hasMore = () => Boolean(data() && data()!.rows.length < data()!.total);
  const load = async (mode: ReadMode = "replace") => {
    if (!active || disposed) return false;
    cancel();
    const current = ++generation;
    const request = { ...query(), offset: 0 };
    const previous = data();
    const append = mode === "append" && previous;
    const targetCount =
      mode === "refresh" ? Math.max(request.limit, previous?.rows.length ?? 0) : request.limit;
    failedRead = mode;
    setLoading(true);
    setReadError(null);
    write.clearError();
    setDrag(null);
    try {
      let accumulated: CatalogResult | null = append ? previous : null;
      do {
        const offset = accumulated?.rows.length ?? 0;
        const next = await unwrap(bridge.searchCatalog({ ...request, offset }));
        if (current !== generation || disposed || !active) return false;
        const identifiers = new Set(accumulated?.rows.map(catalogEntryId));
        const changed =
          next.offset !== offset ||
          (accumulated &&
            (next.total !== accumulated.total ||
              next.source !== accumulated.source ||
              next.catalogCount !== accumulated.catalogCount ||
              next.sourceUpdatedAt !== accumulated.sourceUpdatedAt));
        if (changed) {
          failedRead = "refresh";
          throw new ApplicationError("CATALOG_CHANGED");
        }
        if (
          (!next.rows.length && offset < next.total) ||
          offset + next.rows.length > next.total ||
          next.rows.some((row) => {
            const id = catalogEntryId(row);
            if (identifiers.has(id)) return true;
            identifiers.add(id);
            return false;
          })
        ) {
          failedRead = "refresh";
          throw new ApplicationError("IPC_PROTOCOL_ERROR");
        }
        accumulated = { ...next, offset: 0, rows: [...(accumulated?.rows ?? []), ...next.rows] };
      } while (!append && accumulated.rows.length < Math.min(targetCount, accumulated.total));
      setData({ ...accumulated, rows: stableRows(previous?.rows ?? [], accumulated.rows, catalogEntryId) });
      failedRead = null;
      return true;
    } catch (error) {
      if (current === generation && !disposed && active)
        setReadError(error instanceof ApplicationError ? error.code : "PROFILE_OPERATION_FAILED");
    } finally {
      if (current === generation && !disposed && active) setLoading(false);
    }
    return false;
  };
  const read = () => {
    if (!blocked()) return load();
  };
  const canLoadMore = () => !blocked() && !loading() && !readError() && !drag() && hasMore();
  const loadMore = () => {
    if (canLoadMore()) return load("append");
  };
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await refreshShopping();
      if (query().source === "stash" && !(await load("refresh"))) setRefreshFailed(true);
    } catch {
      setRefreshFailed(true);
    }
  };
  const execute = async (command: ShoppingCommand) => {
    setPending(command);
    try {
      const next =
        "action" in command
          ? { added: (await unwrap(bridge.applyListAction(command))).changed > 0 }
          : await unwrap(bridge.addCatalogToShopping(command));
      setPending(null);
      setResult(next);
      setData((previous) =>
        previous
          ? {
              ...previous,
              rows: previous.rows.map((row) =>
                (
                  "action" in command
                    ? "ingredientId" in row && row.ingredientId === command.targets[0]!.id
                    : "flavorId" in row && row.flavorId === command.flavorId
                )
                  ? { ...row, inShopping: true }
                  : row
              )
            }
          : previous
      );
    } catch (error) {
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) setPending(null);
      throw error;
    }
    await refresh();
  };
  const available = (target: CatalogCandidate) =>
    data()?.rows.some(
      (row) =>
        catalogEntryId(row) === catalogEntryId(target) &&
        row.revision === target.revision &&
        (!("ingredientId" in row) || !row.inShopping)
    );
  const add = async (target: CatalogCandidate) => {
    if (blocked() || loading() || readError() || !active || !available(target)) return;
    setResult(null);
    setDrag(null);
    await write.runAction(() =>
      execute(
        "ingredientId" in target
          ? {
              operationId: crypto.randomUUID(),
              action: "shopping",
              group: "ingredients",
              targets: [{ id: target.ingredientId, revision: target.revision }]
            }
          : { operationId: crypto.randomUUID(), flavorId: target.flavorId, revision: target.revision }
      )
    );
  };
  // Saved recipes keep a verified ATF reference after their picker has closed.
  const addPlanned = async ({ flavorId, revision }: CatalogTarget) => {
    if (disposed || blocked()) return;
    setResult(null);
    await write.runAction(() => execute({ operationId: crypto.randomUUID(), flavorId, revision }));
  };
  const canDrop = (event: DragEvent) =>
    active &&
    !blocked() &&
    !loading() &&
    !readError() &&
    Boolean(drag()) &&
    Boolean(event.dataTransfer?.types.includes(CATALOG_DRAG_TYPE));
  onCleanup(() => {
    disposed = true;
    active = false;
    generation++;
    cancel();
    setDrag(null);
  });
  return {
    query,
    data,
    loading,
    hasMore,
    canLoadMore,
    loadMore,
    readError,
    pending,
    result,
    refreshFailed,
    blocked,
    error: write.error,
    busy: write.busy,
    activate: () => {
      active = true;
      void read();
    },
    deactivate: () => {
      active = false;
      generation++;
      cancel();
      setLoading(false);
      setDrag(null);
      if (query().query) {
        setQuery((previous) => ({ ...previous, query: "", offset: 0 }));
        setData(null);
        setReadError(null);
        failedRead = null;
      }
    },
    reload: () => {
      if (!blocked()) return load(failedRead ?? "refresh");
    },
    configure: (patch: Partial<CatalogQuery>, delay = 180) => {
      if (blocked()) return;
      const next = { ...query(), ...patch, offset: 0 };
      if (JSON.stringify(next) === JSON.stringify(query())) return;
      if (next.source !== query().source) {
        next.manufacturer = null;
        next.offset = 0;
        setData(null);
        setResult(null);
      }
      setQuery(next);
      generation++;
      setDrag(null);
      cancel();
      if (active) {
        setLoading(true);
        timer = setTimeout(() => void read(), delay);
      }
    },
    add,
    addPlanned,
    clearResult: () => {
      if (blocked()) return;
      setResult(null);
      write.clearError();
    },
    retry: () =>
      write.runAction(async () => {
        if (pending()) await execute(pending()!);
      }),
    refresh: () => write.runAction(refresh),
    startDrag: (target: CatalogCandidate, event: DragEvent) => {
      if (!active || blocked() || loading() || readError() || !available(target) || !event.dataTransfer) {
        event.preventDefault();
        return;
      }
      const payload = JSON.stringify({
        target:
          "ingredientId" in target
            ? { ingredientId: target.ingredientId, revision: target.revision }
            : { flavorId: target.flavorId, revision: target.revision },
        nonce: crypto.randomUUID()
      });
      setDrag(payload);
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData(CATALOG_DRAG_TYPE, payload);
    },
    endDrag: () => setDrag(null),
    canDrop,
    drop: (event: DragEvent) => {
      if (!canDrop(event)) return;
      event.preventDefault();
      const payload = event.dataTransfer?.getData(CATALOG_DRAG_TYPE);
      if (payload !== drag()) return;
      setDrag(null);
      const { target } = JSON.parse(payload!) as { target: CatalogCandidate };
      void add(target);
    }
  };
}
export type CatalogStore = ReturnType<typeof createCatalogStore>;
