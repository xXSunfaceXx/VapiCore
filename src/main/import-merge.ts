import type { IngredientMergeLookupRow } from "./db";
import type { AtfCatalogRow, IngredientRow } from "../shared/types";
import {
  canonicalFlavorKey,
  createImportedIngredientId,
  indexFlavorIdentities
} from "../shared/flavor-identity";
import { buildAtfFlavorUrlFromSlug } from "./atf-flavor-url";
import { atfCatalogIdentityMatches } from "../shared/atf-identity";
import { normalizeManufacturerIdentityLabel } from "../shared/manufacturer";
import type { ImportFlavorCandidate } from "./stash-import";
import { densityFromCarrier, roundTo } from "../shared/utils/math";
import { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "../shared/constants";
import { inferCarrierFromNameAndUrl, inferKindFromName, parseNicStrengthFromName } from "./import-inference";

const mergeIngredientRows = (base: IngredientRow, incoming: IngredientRow) => {
  return {
    ...base,
    ...incoming,
    rating: Math.max(base.rating ?? 0, incoming.rating ?? 0),
    atf_stats_json: incoming.atf_stats_json ?? base.atf_stats_json,
    atf_stats_updated_at: incoming.atf_stats_updated_at ?? base.atf_stats_updated_at
  } satisfies IngredientRow;
};

const buildMergedIngredientRow = (args: {
  targetId: string;
  candidate: ImportFlavorCandidate;
  targetBase: IngredientRow | null;
  targetMatchedUrl: string | null;
  matchedUrl: string | null;
}) => {
  const { targetId, candidate, targetBase, targetMatchedUrl, matchedUrl } = args;
  const kind = inferKindFromName(candidate.name);
  const carrierFromName = inferCarrierFromNameAndUrl(candidate.name, matchedUrl ?? candidate.url ?? null);
  const carrier = kind === "VG" ? "VG" : kind === "PG" ? "PG" : carrierFromName.carrier;
  const pg_pct = kind === "VG" ? 0 : kind === "PG" ? 100 : carrierFromName.pg_pct;
  const vg_pct = kind === "VG" ? 100 : kind === "PG" ? 0 : carrierFromName.vg_pct;
  const fallbackDensity = densityFromCarrier(pg_pct, vg_pct, PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML);
  const density_g_ml =
    candidate.density_g_ml !== null && candidate.density_g_ml > 0
      ? candidate.density_g_ml
      : (targetBase?.density_g_ml ?? roundTo(fallbackDensity, 3));
  const nicStrength =
    kind === "Nicotine"
      ? (parseNicStrengthFromName(candidate.name) ?? targetBase?.nic_strength_mg_ml ?? null)
      : null;
  const manufacturer =
    normalizeManufacturerIdentityLabel(candidate.manufacturer) || targetBase?.manufacturer || "ELR";
  const url =
    targetBase?.url ??
    targetMatchedUrl ??
    (candidate.url && candidate.url.trim().length > 0 ? candidate.url.trim() : null);

  return {
    id: targetId,
    name: targetBase?.name ?? candidate.name.trim(),
    manufacturer,
    kind,
    carrier,
    pg_pct,
    vg_pct,
    nic_strength_mg_ml: nicStrength,
    density_g_ml,
    user_single_pct: targetBase?.user_single_pct ?? null,
    user_recommended_pct: targetBase?.user_recommended_pct ?? null,
    user_max_pct: targetBase?.user_max_pct ?? null,
    steep_days: targetBase?.steep_days ?? null,
    steep_days_max: targetBase?.steep_days_max ?? null,
    vendor: targetBase?.vendor ?? null,
    purchase_date: targetBase?.purchase_date ?? null,
    purchase_cost: candidate.purchase_cost ?? targetBase?.purchase_cost ?? null,
    purchase_volume_ml: candidate.purchase_volume_ml ?? targetBase?.purchase_volume_ml ?? null,
    cost_per_ml: candidate.cost_per_ml ?? targetBase?.cost_per_ml ?? null,
    stock_ml: candidate.stock_ml ?? targetBase?.stock_ml ?? null,
    low_stock_threshold_ml: targetBase?.low_stock_threshold_ml ?? null,
    url,
    shop_url: targetBase?.shop_url ?? null,
    notes: candidate.notes ?? targetBase?.notes ?? null,
    rating: targetBase?.rating ?? 0,
    is_active: targetBase?.is_active ?? 1,
    is_stashed: 1,
    category: targetBase?.category ?? null,
    categories_csv: targetBase?.categories_csv ?? null,
    atf_stats_json: targetBase?.atf_stats_json ?? null,
    atf_stats_updated_at: targetBase?.atf_stats_updated_at ?? null
  } satisfies IngredientRow;
};

export type ExternalMergeResult = {
  rows: IngredientRow[];
  matchedAtf: number;
  unresolved: number;
  deduplicated: number;
};

export const buildExternalImportRows = (
  existingRows: IngredientMergeLookupRow[],
  candidates: ImportFlavorCandidate[],
  catalogMatches: readonly (AtfCatalogRow | null)[] = []
): ExternalMergeResult => {
  const existingById = new Map(existingRows.map((row) => [row.id, row]));
  const existingByIdentity = indexFlavorIdentities(existingRows);
  const rowsById = new Map<string, IngredientRow>();
  const rowsByIdentity = new Map<string, IngredientRow>();
  const atfMatchedIds = new Set<string>();

  for (const [index, candidate] of candidates.entries()) {
    const key = canonicalFlavorKey(candidate.manufacturer, candidate.name);
    const existing = existingByIdentity.get(key);
    const inBatch = rowsByIdentity.get(key);
    const catalogCandidate = catalogMatches[index];
    const catalogMatch =
      catalogCandidate && atfCatalogIdentityMatches(candidate, catalogCandidate) ? catalogCandidate : null;
    const catalogId = catalogMatch ? "atf:" + catalogMatch.flavor_id : null;
    const availableCatalogId = catalogId && !existingById.has(catalogId) ? catalogId : null;
    const targetId = inBatch?.id ?? existing?.id ?? availableCatalogId ?? createImportedIngredientId();
    const catalogUrl = catalogMatch ? buildAtfFlavorUrlFromSlug(catalogMatch.slug) : null;
    const nextRow = buildMergedIngredientRow({
      targetId,
      candidate,
      targetBase: inBatch ?? null,
      targetMatchedUrl: existing?.url ?? catalogUrl,
      matchedUrl: catalogUrl ?? existing?.url ?? null
    });
    const row = inBatch ? mergeIngredientRows(inBatch, nextRow) : nextRow;
    rowsById.set(targetId, row);
    if (key) rowsByIdentity.set(key, row);
    if (catalogMatch || existing?.id.startsWith("atf:")) atfMatchedIds.add(targetId);
  }

  return {
    rows: Array.from(rowsById.values()),
    matchedAtf: atfMatchedIds.size,
    unresolved: rowsById.size - atfMatchedIds.size,
    deduplicated: candidates.length - rowsById.size
  };
};
