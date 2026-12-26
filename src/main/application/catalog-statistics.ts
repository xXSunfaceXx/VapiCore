import { atfIngredientSummarySchema } from "../../shared/contracts/atf-stats";
import type { AtfCatalogRow, AtfFlavorStats, IngredientRow } from "../../shared/types";
import {
  atfStatsMatchIngredient,
  atfFlavorSlugFromUrl,
  parseAtfIngredientId
} from "../../shared/atf-identity";
import {
  boundedAtfStatsSchema,
  preferredAtfStatistics,
  readAtfUsageCache
} from "../../shared/application/atf-usage-contract";
import { buildAtfFlavorUrlFromSlug } from "../atf-flavor-url";
import type { VapiDB } from "../db";
import { checkAtfSignal } from "./atf-update-scheduler";

export function catalogStatistics(row: AtfCatalogRow | null) {
  if (!row?.usage_json || row.usage_json.length > 1_000_000) return null;
  try {
    return (
      boundedAtfStatsSchema.safeParse({
        sourceUrl: buildAtfFlavorUrlFromSlug(row.slug),
        fetchedAt: row.updated_at,
        flavorId: row.flavor_id,
        flavorName: row.name,
        flavorSlug: row.slug,
        vendorName: row.vendor_name,
        vendorAbbr: row.vendor_abbr,
        recipes: row.recipes,
        averagePercent: row.average_percent,
        recMinPercent: row.rec_min_percent,
        recMaxPercent: row.rec_max_percent,
        usage: JSON.parse(row.usage_json)
      }).data ?? null
    );
  } catch {
    return null;
  }
}

export function ingredientCatalogReference(db: VapiDB, ingredient: IngredientRow) {
  const reference = db.getAtfCatalogReference(ingredient) ?? db.resolveAtfCatalogIdentities([ingredient])[0];
  return reference &&
    atfStatsMatchIngredient(ingredient, {
      flavorId: reference.flavor_id,
      flavorSlug: reference.slug,
      flavorName: reference.name,
      vendorName: reference.vendor_name,
      vendorAbbr: reference.vendor_abbr
    })
    ? reference
    : null;
}

export function ingredientCatalogStatistics(db: VapiDB, ingredient: IngredientRow) {
  const reference = ingredientCatalogReference(db, ingredient);
  const complete = reference?.usage_json
    ? reference
    : reference
      ? db.getAtfCatalogReference({ id: "atf:" + reference.flavor_id })
      : null;
  const stats = catalogStatistics(complete);
  return stats && atfStatsMatchIngredient(ingredient, stats) ? stats : null;
}

export const statisticsCatalogRow = (stats: AtfFlavorStats): AtfCatalogRow => ({
  flavor_id: stats.flavorId,
  name: stats.flavorName,
  slug: stats.flavorSlug,
  vendor_name: stats.vendorName,
  vendor_abbr: stats.vendorAbbr,
  recipes: stats.recipes,
  average_percent: stats.averagePercent,
  rec_min_percent: stats.recMinPercent,
  rec_max_percent: stats.recMaxPercent,
  usage_json: JSON.stringify(stats.usage),
  updated_at: stats.fetchedAt
});

/** Existing identities only. Single and bulk requests share the same monotonic curve merge. */
export function storeCatalogStatistics(
  db: VapiDB,
  rows: AtfCatalogRow[],
  ingredients: Array<{ id: string; json: string; updatedAt: string }> = []
) {
  const accepted: AtfCatalogRow[] = [];
  for (const row of rows) {
    const current = db.getAtfCatalogReference({ id: "atf:" + row.flavor_id });
    if (!current || current.slug !== row.slug) continue;
    const next = catalogStatistics(row);
    const previous = catalogStatistics(current);
    if (!next || preferredAtfStatistics(previous, next) !== next) continue;
    // A statistics request cannot rename identities or discover catalog entries.
    accepted.push({
      ...current,
      recipes: row.recipes,
      average_percent: row.average_percent,
      rec_min_percent: row.rec_min_percent,
      rec_max_percent: row.rec_max_percent,
      usage_json: row.usage_json,
      updated_at: row.updated_at
    });
  }
  db.saveAtfStatistics(accepted, ingredients);
  return accepted.map((row) => row.flavor_id);
}

/** Only the explicit catalog update writes these caches. Each batch re-reads current identities. */
export async function refreshCatalogIngredientStatistics(
  access: <Value>(operation: (db: VapiDB) => Value) => Promise<Value>,
  signal: AbortSignal,
  selectedIds?: ReadonlySet<number>,
  ingredientIds?: readonly string[]
) {
  const ids =
    ingredientIds ??
    (await access((db) =>
      db
        .listIngredients()
        .filter((row) => row.kind === "Flavor")
        .map((row) => row.id)
    ));
  for (let offset = 0; offset < ids.length; offset += 50) {
    checkAtfSignal(signal);
    await access((db) => {
      for (const id of ids.slice(offset, offset + 50)) {
        const ingredient = db.getIngredient(id);
        if (!ingredient || ingredient.kind !== "Flavor") continue;
        const stats = ingredientCatalogStatistics(db, ingredient);
        if (!stats || (selectedIds && !selectedIds.has(stats.flavorId))) continue;
        const own = readAtfUsageCache(ingredient);
        if (preferredAtfStatistics(own, stats) !== stats) continue;
        db.updateIngredientAtfStats(id, JSON.stringify(stats), stats.fetchedAt);
      }
    });
    // Leave the event loop available for cancel/lock and other profile commands between DB batches.
    if (offset + 50 < ids.length) await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Read-only percentages for the ingredient list. Never copy full distributions into list IPC or writes. */
export function withCatalogIngredientSummaries(db: VapiDB, ingredients: IngredientRow[]): IngredientRow[] {
  const resolve = db.createAtfCatalogResolver();
  return ingredients.map((ingredient) => {
    // Drop any old projection before resolving current identity and catalog data.
    const row = { ...ingredient };
    delete row.atf_summary;
    if (row.kind !== "Flavor") return row;
    const own = readAtfUsageCache(row);
    const bound = parseAtfIngredientId(row.id) !== null || Boolean(atfFlavorSlugFromUrl(row.url));
    const catalog = bound ? db.getAtfCatalogReference(row, false) : resolve([row])[0];
    const valid =
      catalog &&
      atfStatsMatchIngredient(row, {
        flavorId: catalog.flavor_id,
        flavorSlug: catalog.slug,
        flavorName: catalog.name,
        vendorAbbr: catalog.vendor_abbr,
        vendorName: catalog.vendor_name
      });
    const timestamp = (date: string) => {
      const value = Date.parse(date);
      return Number.isFinite(value) && value <= Date.now() ? value : -Infinity;
    };
    const catalogTime = catalog ? timestamp(catalog.updated_at) : -Infinity;
    if (
      !valid ||
      !catalog ||
      catalogTime === -Infinity ||
      [catalog.average_percent, catalog.rec_min_percent, catalog.rec_max_percent].some(
        (value) => !Number.isFinite(value) || value < 0
      ) ||
      (own && (timestamp(own.fetchedAt) >= catalogTime || (own.recipes > 0 && catalog.recipes === 0)))
    )
      return row;
    const summary = atfIngredientSummarySchema.safeParse({
      flavorId: catalog.flavor_id,
      flavorSlug: catalog.slug,
      flavorName: catalog.name,
      vendorName: catalog.vendor_name,
      vendorAbbr: catalog.vendor_abbr,
      fetchedAt: new Date(catalogTime).toISOString(),
      averagePercent: catalog.average_percent,
      recMinPercent: catalog.rec_min_percent,
      recMaxPercent: catalog.rec_max_percent
    });
    return summary.success ? { ...row, atf_summary: summary.data } : row;
  });
}
