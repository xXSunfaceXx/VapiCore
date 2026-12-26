import type { VapiDB } from "../db";
import {
  ingredientCatalogStatistics,
  statisticsCatalogRow,
  storeCatalogStatistics
} from "./catalog-statistics";
import type { IngredientRow } from "../../shared/types";
import { atfFlavorSlugFromUrl, atfStatsMatchIngredient } from "../../shared/atf-identity";
import { buildAtfFlavorUrlFromSlug } from "../atf-flavor-url";
import { fetchAtfFlavorStats } from "../atf-service";
import { AtfRequestError } from "../atf-http";
import { checkAtfSignal, type createAtfUpdateScheduler } from "./atf-update-scheduler";
import {
  ATF_USAGE_CACHE_TTL_MS,
  readAtfUsageCache,
  boundedAtfStatsSchema,
  hasAtfUsagePoints,
  preferredAtfStatistics,
  type AtfUsageFault,
  type AtfUsageRequest,
  type AtfUsageResult
} from "../../shared/application/atf-usage-contract";

export class AtfUsageError extends Error {
  constructor(readonly code: AtfUsageFault) {
    super(code);
  }
}
const identity = (row: IngredientRow) =>
  JSON.stringify([row.id, row.kind, row.name, row.manufacturer, row.url]);
const date = (raw: string | null) =>
  raw && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : null;
export const atfUsageSource = (db: VapiDB, row: IngredientRow) => {
  const explicit = atfFlavorSlugFromUrl(row.url);
  const reference = db.getAtfCatalogReference(row) ?? db.resolveAtfCatalogIdentities([row])[0];
  const slug = explicit || reference?.slug;
  return slug ? buildAtfFlavorUrlFromSlug(slug) : null;
};
const fault = (error: unknown): AtfUsageFault => {
  if (error instanceof AtfUsageError) return error.code;
  if (error instanceof Error && "code" in error && error.code === "NETWORK_DISABLED")
    return "ATF_USAGE_OFFLINE";
  if (error instanceof AtfRequestError) {
    if (error.status === 429) return "ATF_USAGE_RATE_LIMIT";
    if (error.kind === "cancelled") return "ATF_USAGE_CANCELLED";
    if (error.kind === "timeout") return "ATF_USAGE_TIMEOUT";
    if (error.kind === "transport") return "ATF_USAGE_TRANSPORT";
    return "ATF_USAGE_INVALID";
  }
  return "ATF_USAGE_FAILED";
};

export function createAtfUsageService(deps: {
  access: <Value>(operation: (db: VapiDB) => Value) => Promise<Value>;
  ensureAllowed: () => void;
  enabled: (db: VapiDB) => boolean;
  scheduler: ReturnType<typeof createAtfUpdateScheduler>;
  fetchImpl?: typeof fetch;
  onCommitted?: () => void;
}) {
  const active = new Map<
    number,
    {
      request: AtfUsageRequest;
      controller: AbortController;
      promise: Promise<AtfUsageResult>;
    }
  >();
  const stop = (ownerId?: number) => {
    for (const [owner, request] of active) {
      if (ownerId !== undefined && owner !== ownerId) continue;
      request.controller.abort();
      active.delete(owner);
    }
  };
  const load = async (request: AtfUsageRequest, signal: AbortSignal): Promise<AtfUsageResult> => {
    const initial = await deps.access((db) => {
      checkAtfSignal(signal);
      const ingredient = db.getIngredient(request.ingredientId);
      if (!ingredient || ingredient.kind !== "Flavor") throw new AtfUsageError("ATF_USAGE_MISSING");
      const ownCache = readAtfUsageCache(ingredient);
      const catalogCache = ingredientCatalogStatistics(db, ingredient);
      const cached = preferredAtfStatistics(ownCache, catalogCache);
      const updatedAt = date(cached?.fetchedAt ?? null);
      const timestamp = updatedAt ? Date.parse(updatedAt) : NaN;
      const age = Date.now() - timestamp;
      const stale = !Number.isFinite(age) || age < 0 || age > ATF_USAGE_CACHE_TTL_MS;
      return {
        ingredient,
        cached,
        updatedAt,
        stale,
        enabled: deps.enabled(db),
        source: atfUsageSource(db, ingredient)
      };
    });
    checkAtfSignal(signal);
    const cachedResult = (notice: AtfUsageFault | null): AtfUsageResult => ({
      ingredientId: request.ingredientId,
      stats: initial.cached!,
      updatedAt: initial.updatedAt,
      source: "cache",
      stale: initial.stale,
      notice
    });
    // Display usable local distributions immediately. Only deliberate refresh or missing points fetches.
    if (hasAtfUsagePoints(initial.cached) && !request.refresh)
      return cachedResult(!initial.enabled && initial.stale ? "ATF_USAGE_OFFLINE" : null);
    if (!initial.enabled) {
      if (initial.cached) return cachedResult("ATF_USAGE_OFFLINE");
      throw new AtfUsageError("ATF_USAGE_OFFLINE");
    }
    if (!initial.source) {
      if (initial.cached) return cachedResult("ATF_USAGE_MISSING");
      throw new AtfUsageError("ATF_USAGE_MISSING");
    }
    try {
      const startedAt = new Date().toISOString();
      const fetched = await fetchAtfFlavorStats(initial.source, {
        ensureNetworkEnabled: deps.ensureAllowed,
        waitForAtfRequestSlot: () => deps.scheduler.wait(signal, deps.ensureAllowed),
        deferAtfRequestsUntil: deps.scheduler.defer,
        fetchImpl: deps.fetchImpl,
        signal
      });
      const stats = { ...fetched, fetchedAt: startedAt };
      checkAtfSignal(signal);
      if (
        !boundedAtfStatsSchema.safeParse(stats).success ||
        !atfStatsMatchIngredient(initial.ingredient, stats) ||
        stats.flavorSlug.toLowerCase() !== atfFlavorSlugFromUrl(initial.source)
      )
        throw new AtfUsageError("ATF_USAGE_INVALID");
      let changed = false;
      const result = await deps.access((db) => {
        checkAtfSignal(signal);
        deps.ensureAllowed();
        const current = db.getIngredient(request.ingredientId);
        if (
          !current ||
          identity(current) !== identity(initial.ingredient) ||
          atfUsageSource(db, current) !== initial.source
        )
          throw new AtfUsageError("ATF_USAGE_CHANGED");
        const previous = preferredAtfStatistics(
          readAtfUsageCache(current),
          ingredientCatalogStatistics(db, current)
        );
        if (hasAtfUsagePoints(previous) && !hasAtfUsagePoints(stats))
          throw new AtfUsageError("ATF_USAGE_INVALID");
        const chosen = preferredAtfStatistics(previous, stats)!;
        const updatedAt = chosen.fetchedAt;
        const json = JSON.stringify(chosen);
        const stored = storeCatalogStatistics(
          db,
          [statisticsCatalogRow(chosen)],
          [
            {
              id: current.id,
              json,
              updatedAt
            }
          ]
        );
        changed =
          stored.length > 0 || current.atf_stats_json !== json || current.atf_stats_updated_at !== updatedAt;
        return {
          ingredientId: current.id,
          stats: chosen,
          updatedAt,
          source: chosen === stats ? ("network" as const) : ("cache" as const),
          stale: false,
          notice: null
        };
      });
      if (changed) {
        try {
          deps.onCommitted?.();
        } catch {
          /* Notification failure cannot undo a committed cache. */
        }
      }
      return result;
    } catch (error) {
      if (signal.aborted) throw new AtfUsageError("ATF_USAGE_CANCELLED");
      const reason = fault(error);
      if (reason === "ATF_USAGE_CHANGED") throw new AtfUsageError(reason);
      const fallback = await deps.access((db) => {
        checkAtfSignal(signal);
        const current = db.getIngredient(request.ingredientId);
        if (
          !current ||
          identity(current) !== identity(initial.ingredient) ||
          atfUsageSource(db, current) !== initial.source
        )
          throw new AtfUsageError("ATF_USAGE_CHANGED");
        return preferredAtfStatistics(
          initial.cached,
          readAtfUsageCache(current),
          ingredientCatalogStatistics(db, current)
        );
      });
      if (fallback) {
        const age = Date.now() - Date.parse(fallback.fetchedAt);
        return {
          ingredientId: request.ingredientId,
          stats: fallback,
          updatedAt: date(fallback.fetchedAt),
          source: "cache",
          stale: age < 0 || age > ATF_USAGE_CACHE_TTL_MS,
          notice: reason
        };
      }
      throw new AtfUsageError(reason);
    }
  };
  return {
    stop,
    cancel: (ownerId: number, requestId: string) => {
      if (active.get(ownerId)?.request.requestId === requestId) stop(ownerId);
      return null;
    },
    load: (ownerId: number, request: AtfUsageRequest) => {
      const previous = active.get(ownerId);
      if (previous?.request.requestId === request.requestId) {
        if (
          previous.request.ingredientId !== request.ingredientId ||
          Boolean(previous.request.refresh) !== Boolean(request.refresh)
        )
          return Promise.reject(new AtfUsageError("ATF_USAGE_CHANGED"));
        return previous.promise;
      }
      stop(ownerId);
      const controller = new AbortController();
      const promise = load(request, controller.signal)
        .catch((error: unknown) => {
          if (controller.signal.aborted) throw new AtfUsageError("ATF_USAGE_CANCELLED");
          if (error instanceof AtfUsageError) throw error;
          throw new AtfUsageError(fault(error));
        })
        .finally(() => {
          if (active.get(ownerId)?.controller === controller) active.delete(ownerId);
        });
      active.set(ownerId, { request, controller, promise });
      return promise;
    }
  };
}
