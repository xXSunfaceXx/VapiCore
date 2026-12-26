import { importAtfRecipeFromUrl } from "../recipe-export";
import { createHash, randomUUID } from "node:crypto";
import { createAtfUsageService } from "./atf-usage-service";
import type { VapiDB } from "../db";
import { AtfRequestError } from "../atf-http";
import { updateAtfCatalog } from "./atf-catalog-update";
import { checkAtfSignal, createAtfUpdateScheduler } from "./atf-update-scheduler";
import {
  idleCatalogJob,
  catalogUpdateSelectionSchema,
  defaultCatalogUpdateSelection,
  networkStateSchema,
  type CatalogJob,
  type CatalogUpdateRequest
} from "../../shared/application/network-contract";

export class NetworkError extends Error {
  constructor(readonly code: "NETWORK_DISABLED" | "NETWORK_CHANGED" | "NETWORK_BUSY") {
    super(code);
  }
}
const PREFERENCES_KEY = "app_preferences_v1";
const SETTINGS_KEY = "vapi-settings-v2";
type CatalogDiagnosticEvent =
  | "atf:catalog:retry"
  | "atf:catalog:failed"
  | "atf:catalog:completed"
  | "atf:catalog:partial"
  | "atf:catalog:cancelled";
type CatalogDiagnosticMetadata = {
  offset: number;
  attempt?: number;
  delayMs?: number;
  reason?: string;
  updatedFlavors?: number;
  updatedVendors?: number;
  updatedStatistics?: number;
  newFlavors?: number;
  newVendors?: number;
  skippedEntries?: number;
  skippedStatistics?: number;
  unmatchedIngredients?: number;
};
export function readNetworkPermission(db: VapiDB) {
  const preferences = JSON.parse(db.getAppState(PREFERENCES_KEY) ?? "{}");
  const settings = JSON.parse(preferences[SETTINGS_KEY] ?? "{}");
  const enabled = settings.networkEnabled === true;
  return {
    preferences,
    settings,
    enabled,
    revision: createHash("sha256")
      .update(JSON.stringify([enabled, settings.networkRevision ?? null]))
      .digest("hex")
  };
}
export function createNetworkService(deps: {
  access: <Value>(operation: (db: VapiDB) => Value) => Promise<Value>;
  ensureAllowed: () => void;
  fetchImpl?: typeof fetch;
  onChanged?: (kind: "data" | "network") => void;
  onDiagnostic?: (event: CatalogDiagnosticEvent, metadata: CatalogDiagnosticMetadata) => void;
}) {
  let job = idleCatalogJob();
  let controller: AbortController | null = null;
  const scheduler = createAtfUpdateScheduler();
  const changed = (kind: "data" | "network") => {
    try {
      deps.onChanged?.(kind);
    } catch {
      /* A closed view cannot invalidate confirmed state. */
    }
  };
  const finished = () => {
    const events = {
      succeeded: "atf:catalog:completed",
      partial: "atf:catalog:partial",
      failed: "atf:catalog:failed",
      cancelled: "atf:catalog:cancelled"
    } as const;
    if (job.phase !== "idle" && job.phase !== "running")
      diagnostic(events[job.phase], {
        offset: job.offset,
        updatedFlavors: job.updatedFlavors,
        updatedVendors: job.updatedVendors,
        updatedStatistics: job.updatedStatistics,
        newFlavors: job.newFlavors,
        newVendors: job.newVendors,
        skippedEntries: job.skippedEntries,
        skippedStatistics: job.skippedStatistics,
        unmatchedIngredients: job.unmatchedIngredients,
        ...(job.error ? { reason: job.error } : {})
      });
    changed("network");
    changed("data");
  };
  const usage = createAtfUsageService({
    ...deps,
    scheduler,
    onCommitted: () => changed("data"),
    enabled: (db) => readNetworkPermission(db).enabled
  });
  const recipeRequests = new Set<AbortController>();
  const diagnostic = (event: CatalogDiagnosticEvent, metadata: CatalogDiagnosticMetadata) => {
    try {
      deps.onDiagnostic?.(event, metadata);
    } catch {
      return;
    }
  };
  const stopCatalog = () => {
    if (job.phase !== "running") return;
    controller?.abort();
    job = { ...job, phase: "cancelled", retryAt: null, retryAttempt: 0, error: null };
    finished();
  };
  const stop = () => {
    usage.stop();
    for (const request of recipeRequests) request.abort();
    stopCatalog();
  };
  const state = (db: VapiDB) => {
    const permission = readNetworkPermission(db);
    const date = (key: string) => {
      const raw = db.getAtfSyncMeta(key);
      return raw && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : null;
    };
    let selection = defaultCatalogUpdateSelection();
    if (job.phase === "running") {
      try {
        selection = catalogUpdateSelectionSchema.parse(
          JSON.parse(db.getAtfSyncMeta("update_selection") ?? "null")
        );
      } catch {
        /* An inactive profile has no selection to restore. */
      }
    }
    return networkStateSchema.parse({
      enabled: permission.enabled,
      revision: permission.revision,
      count: db.getAtfCatalogCount(),
      lastSuccessAt: date("online_completed_at"),
      seedUpdatedAt: date("seed_source_updated_at"),
      statisticsUpdatedAt: date("statistics_completed_at"),
      selection,
      job
    });
  };
  return {
    importRecipe: async (url: string, outerSignal: AbortSignal) => {
      checkAtfSignal(outerSignal);
      deps.ensureAllowed();
      const request = new AbortController();
      const abort = () => request.abort();
      outerSignal.addEventListener("abort", abort, { once: true });
      recipeRequests.add(request);
      try {
        const result = await importAtfRecipeFromUrl(url, {
          signal: request.signal,
          fetchImpl: deps.fetchImpl,
          ensureNetworkEnabled: deps.ensureAllowed,
          waitForAtfRequestSlot: () => scheduler.wait(request.signal, deps.ensureAllowed),
          deferAtfRequestsUntil: scheduler.defer
        });
        checkAtfSignal(request.signal);
        deps.ensureAllowed();
        return result;
      } finally {
        outerSignal.removeEventListener("abort", abort);
        recipeRequests.delete(request);
      }
    },
    loadUsage: usage.load,
    cancelUsage: usage.cancel,
    stopUsage: usage.stop,
    state,
    stop,
    permission: (db: VapiDB, command: { enabled: boolean; expectedRevision: string }) => {
      const current = readNetworkPermission(db);
      if (current.revision !== command.expectedRevision) throw new NetworkError("NETWORK_CHANGED");
      if (!command.enabled) stop();
      current.settings.networkEnabled = command.enabled;
      current.settings.networkRevision = randomUUID();
      current.preferences[SETTINGS_KEY] = JSON.stringify(current.settings);
      db.setAppState(PREFERENCES_KEY, JSON.stringify(current.preferences));
      return state(db);
    },
    cancel: (db: VapiDB, id: string) => {
      if (id !== job.id) throw new NetworkError("NETWORK_CHANGED");
      stopCatalog();
      return state(db);
    },
    start: (db: VapiDB, request: CatalogUpdateRequest, prepareCatalog: () => void) => {
      const selection = request.selection;
      if (job.id === request.operationId) {
        if (JSON.stringify(selection) !== db.getAtfSyncMeta("update_selection"))
          throw new NetworkError("NETWORK_CHANGED");
        return state(db);
      }
      if (job.phase === "running") throw new NetworkError("NETWORK_BUSY");
      if (request.expectedJobId !== job.id) throw new NetworkError("NETWORK_CHANGED");
      deps.ensureAllowed();
      prepareCatalog();
      db.setAtfSyncMeta("update_selection", JSON.stringify(selection));
      controller = new AbortController();
      const signal = controller.signal;
      job = { ...idleCatalogJob(), id: request.operationId, phase: "running" };
      changed("network");
      const current = () => !signal.aborted && job.id === request.operationId && job.phase === "running";
      void updateAtfCatalog({
        selection,
        signal,
        scheduler,
        fetchImpl: deps.fetchImpl,
        ensureAllowed: deps.ensureAllowed,
        access: (operation) =>
          deps.access((active) => {
            checkAtfSignal(signal);
            deps.ensureAllowed();
            return operation(active);
          }),
        progress: (patch) => {
          if (current()) {
            job = { ...job, ...patch };
            if (patch.retryAttempt && patch.retryAt)
              diagnostic("atf:catalog:retry", {
                offset: job.offset,
                attempt: patch.retryAttempt,
                delayMs: Math.max(0, Date.parse(patch.retryAt) - Date.now())
              });
          }
        }
      }).then(
        () => {
          if (current()) {
            job = {
              ...job,
              phase:
                job.skippedEntries + job.skippedStatistics + job.unmatchedIngredients > 0
                  ? "partial"
                  : "succeeded",
              retryAt: null
            };
            finished();
          }
        },
        (error: unknown) => {
          if (!current()) return;
          let reason: CatalogJob["error"] = "storage";
          if (error instanceof AtfRequestError) {
            reason =
              error.status === 429
                ? "rate-limit"
                : error.kind === "timeout" || error.kind === "transport" || error.kind === "http"
                  ? error.kind
                  : "invalid-response";
          } else if (error instanceof Error && error.message.startsWith("ATF")) reason = "invalid-response";
          job = { ...job, phase: "failed", error: reason, retryAt: null };
          finished();
        }
      );
      return state(db);
    }
  };
}
