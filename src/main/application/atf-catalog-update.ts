import {
  ingredientCatalogReference,
  refreshCatalogIngredientStatistics,
  storeCatalogStatistics
} from "./catalog-statistics";
import { catalogStorageRowSchema } from "./catalog-record";
import type { VapiDB } from "../db";
import { ATF_CURVE_BATCH_SIZE, fetchAtfCatalogCurves, fetchAtfCatalogPage } from "../atf-service";
import type { AtfCatalogRow } from "../../shared/types";
import { ATF_MAX_AUTOMATIC_WAIT_MS, AtfRequestError, isRetryableAtfError } from "../atf-http";
import { normalizeManufacturerIdentityLabel } from "../../shared/manufacturer";
import { checkAtfSignal, createAtfUpdateScheduler, waitAtfDelay } from "./atf-update-scheduler";
import { type CatalogJob, type CatalogUpdateSelection } from "../../shared/application/network-contract";

const vendorKey = (name: string | null, abbreviation: string | null) => {
  const abbr = normalizeManufacturerIdentityLabel(abbreviation ?? "").trim();
  if (abbr) return "abbr:" + abbr.toUpperCase();
  const label = normalizeManufacturerIdentityLabel(name ?? "").trim();
  return label ? "name:" + label.toLowerCase() : "";
};
const invalid = () =>
  new AtfRequestError("invalid-response", "ATF catalog is incomplete or changed during the update.");
export async function updateAtfCatalog(deps: {
  access: <Value>(operation: (db: VapiDB) => Value) => Promise<Value>;
  signal: AbortSignal;
  ensureAllowed: () => void;
  fetchImpl?: typeof fetch;
  scheduler: ReturnType<typeof createAtfUpdateScheduler>;
  progress: (patch: Partial<CatalogJob>) => void;
  selection: CatalogUpdateSelection;
}) {
  const { signal, scheduler } = deps;
  const selection = deps.selection;
  if (!selection.catalog && selection.curves === "none") throw invalid();
  const previous = await deps.access((db) => {
    const vendors = new Set(
      db
        .listAtfCatalogVendors()
        .map((row) => vendorKey(row.vendor_name, row.vendor_abbr))
        .filter(Boolean)
    );
    db.setAtfSyncMeta("last_error", "incomplete");
    db.setAtfSyncMeta("last_started_at", new Date().toISOString());
    db.setAtfSyncMeta("last_offset", "0");
    db.setAtfSyncMeta("last_total_count", "0");
    return { vendors };
  });
  let pageLimit = 100;
  const requestOptions = {
    ensureNetworkEnabled: deps.ensureAllowed,
    waitForAtfRequestSlot: () => scheduler.wait(signal, deps.ensureAllowed),
    deferAtfRequestsUntil: scheduler.defer,
    fetchImpl: deps.fetchImpl,
    signal
  };
  const withRetry = async <Value>(operation: () => Promise<Value>): Promise<Value> => {
    for (let attempt = 0; ; attempt++) {
      checkAtfSignal(signal);
      deps.ensureAllowed();
      try {
        return await operation();
      } catch (error) {
        checkAtfSignal(signal);
        if (!isRetryableAtfError(error) || attempt + 1 >= 6) throw error;
        const serverWait =
          error instanceof AtfRequestError ? Math.max(0, (error.retryAfterAt ?? 0) - Date.now()) : 0;
        if (serverWait > ATF_MAX_AUTOMATIC_WAIT_MS) throw error;
        const delay = Math.max(
          Math.min(30000, 2500 * 2 ** attempt + Math.trunc(Math.random() * 350)),
          serverWait
        );
        deps.progress({ retryAttempt: attempt + 1, retryAt: new Date(Date.now() + delay).toISOString() });
        await waitAtfDelay(delay, signal);
      }
    }
  };
  const fetchPage = (offset: number, sorted: boolean) =>
    withRetry(() =>
      fetchAtfCatalogPage(offset, pageLimit, {
        ...requestOptions,
        includeStatistics: false,
        sort: sorted ? { field: "id", order: "desc" } : null
      })
    );
  const fetchCurves = async (rows: AtfCatalogRow[]): Promise<AtfCatalogRow[]> => {
    try {
      return await withRetry(() => fetchAtfCatalogCurves(rows, requestOptions));
    } catch (error) {
      if (!(error instanceof AtfRequestError) || error.kind !== "response-too-large") throw error;
      if (rows.length === 1) return [];
      const middle = Math.ceil(rows.length / 2);
      const first = await fetchCurves(rows.slice(0, middle));
      return [...first, ...(await fetchCurves(rows.slice(middle)))];
    }
  };
  let offset = 0;
  let total: number | null = null;
  let sorted = true;
  let lastId = Infinity;
  let maxId = 0;
  let newFlavors = 0;
  let newVendors = 0;
  let skippedEntries = 0;
  let rescans = 0;
  const seen = new Set<number>();
  const writtenFlavors = new Set<number>();
  const writtenVendors = new Set<string>();
  const restart = () => {
    offset = 0;
    total = null;
    lastId = Infinity;
    maxId = 0;
    pageLimit = 100;
    skippedEntries = 0;
    seen.clear();
    deps.progress({
      offset: 0,
      total: null,
      skippedEntries: 0,
      skippedStatistics: 0,
      retryAttempt: 0,
      retryAt: null
    });
  };
  while (selection.catalog) {
    let page;
    try {
      page = await fetchPage(offset, sorted);
    } catch (error) {
      if (error instanceof AtfRequestError && error.kind === "response-too-large") {
        if (pageLimit > 1) {
          pageLimit = Math.max(1, Math.floor(pageLimit / 2));
          continue;
        }
        throw error;
      } else {
        if (!(error instanceof AtfRequestError) || error.kind !== "sort-unsupported" || !sorted) throw error;
        sorted = false;
        restart();
        continue;
      }
    }
    checkAtfSignal(signal);
    if (page.totalCount > 100000) throw invalid();
    const received = page.entryIds.length;
    let consistent =
      (total === null || page.totalCount === total) &&
      (received > 0 || offset === page.totalCount) &&
      offset + received <= page.totalCount;
    let nextId = lastId;
    const pageIds = new Set<number>();
    for (const id of page.entryIds) {
      if (id === null) continue;
      if (pageIds.has(id) || seen.has(id) || (sorted && id >= nextId)) consistent = false;
      pageIds.add(id);
      nextId = id;
    }
    if (!consistent) {
      // Offset pagination can shift while ATF adds/removes entries. Only a stable complete pass succeeds.
      if (offset === 0 || rescans >= 2) throw invalid();
      rescans++;
      restart();
      continue;
    }
    total = page.totalCount;
    page.nodes = page.nodes.map((node) => ({ ...node, updated_at: "" }));
    for (const node of page.nodes) if (!catalogStorageRowSchema.safeParse(node).success) throw invalid();
    for (const id of pageIds) {
      seen.add(id);
      maxId = Math.max(maxId, id);
    }
    lastId = nextId;
    await deps.access((db) => {
      const before = db.getAtfCatalogCount();
      db.upsertAtfCatalog(page.nodes, { preserveStatistics: true });
      newFlavors += Math.max(0, db.getAtfCatalogCount() - before);
      for (const node of page.nodes) {
        writtenFlavors.add(node.flavor_id);
        const key = vendorKey(node.vendor_name, node.vendor_abbr);
        if (key) writtenVendors.add(key);
        if (key && !previous.vendors.has(key)) {
          previous.vendors.add(key);
          newVendors++;
        }
      }
      skippedEntries += page.skippedEntries;
      offset += received;
      db.setAtfSyncMeta("last_offset", String(offset));
      db.setAtfSyncMeta("last_total_count", String(total));
      db.setAtfSyncMeta("last_synced_new_flavors", String(newFlavors));
      db.setAtfSyncMeta("last_synced_new_vendors", String(newVendors));
      db.setAtfSyncMeta("last_synced_skipped_statistics", "0");
      db.setAtfSyncMeta("last_synced_skipped_entries", String(skippedEntries));
      db.setAtfSyncMeta("last_synced_rescans", String(rescans));
    });
    deps.progress({
      offset,
      total,
      newFlavors,
      newVendors,
      updatedFlavors: writtenFlavors.size,
      updatedVendors: writtenVendors.size,
      skippedStatistics: 0,
      skippedEntries,
      retryAttempt: 0,
      retryAt: null
    });
    if (offset === total) break;
  }
  if (selection.catalog && skippedEntries === 0) {
    await deps.access((db) => {
      checkAtfSignal(signal);
      const finishedAt = new Date().toISOString();
      db.setAtfCatalogCheckpoint({ finishedAt, maxFlavorId: maxId, totalCount: total! });
      db.setAtfSyncMeta("last_success_at", finishedAt);
    });
  }
  let skippedStatistics = 0;
  let updatedStatistics = 0;
  let unmatchedIngredients = 0;
  if (selection.curves !== "none") {
    const { targets, owners } = await deps.access((db) => {
      checkAtfSignal(signal);
      const rows = new Map<number, AtfCatalogRow>();
      const owners = new Map<number, string[]>();
      for (const ingredient of db.listIngredients()) {
        if (ingredient.kind !== "Flavor") continue;
        const reference = ingredientCatalogReference(db, ingredient);
        if (reference) {
          rows.set(reference.flavor_id, { ...reference, usage_json: null });
          const ids = owners.get(reference.flavor_id) ?? [];
          ids.push(ingredient.id);
          owners.set(reference.flavor_id, ids);
        } else if (selection.curves === "owned") unmatchedIngredients++;
      }
      return {
        targets: selection.curves === "all" ? db.listPopularAtfCatalog(100000, false) : [...rows.values()],
        owners
      };
    });
    deps.progress({
      stage: "curves",
      curveOffset: 0,
      curveTotal: targets.length,
      unmatchedIngredients,
      retryAttempt: 0,
      retryAt: null
    });
    for (let index = 0; index < targets.length; index += ATF_CURVE_BATCH_SIZE) {
      const batch = targets.slice(index, index + ATF_CURVE_BATCH_SIZE);
      const startedAt = new Date().toISOString();
      const updated = (await fetchCurves(batch)).map((row) => ({ ...row, updated_at: startedAt }));
      checkAtfSignal(signal);
      for (const row of updated) if (!catalogStorageRowSchema.safeParse(row).success) throw invalid();
      const saved = await deps.access((db) => {
        checkAtfSignal(signal);
        const accepted = storeCatalogStatistics(db, updated);
        updatedStatistics += accepted.length;
        skippedStatistics += batch.length - accepted.length;
        db.setAtfSyncMeta("last_synced_skipped_statistics", String(skippedStatistics));
        return accepted;
      });
      deps.progress({
        curveOffset: index + batch.length,
        updatedStatistics,
        skippedStatistics,
        retryAttempt: 0,
        retryAt: null
      });
      await refreshCatalogIngredientStatistics(
        deps.access,
        signal,
        new Set(saved),
        saved.flatMap((id) => owners.get(id) ?? [])
      );
    }
    if (updatedStatistics > 0 && skippedStatistics === 0 && unmatchedIngredients === 0) {
      await deps.access((db) => db.setAtfSyncMeta("statistics_completed_at", new Date().toISOString()));
    }
  }
  await deps.access((db) => {
    checkAtfSignal(signal);
    const complete = skippedEntries + skippedStatistics + unmatchedIngredients === 0;
    db.setAtfSyncMeta("last_finished_at", new Date().toISOString());
    db.setAtfSyncMeta("last_synced_count", String(newFlavors));
    db.setAtfSyncMeta("last_error", complete ? "" : "partial");
  });
}
