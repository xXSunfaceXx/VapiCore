import { atfStatsMatchIngredient } from "../../../shared/atf-identity";
import { readAtfUsageCache } from "../../../shared/application/atf-usage-contract";
import {
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
import { baseIngredientKind, ingredientCarrier } from "../../../shared/ingredient-composition";
import type { IngredientRow } from "../../../shared/types";
import { ingredientWriteRowSchema } from "../../../shared/contracts/database-records";
import { normalizeIngredientSteepRange } from "./steep-range";

export const isStashedIngredient = (ingredient: Pick<IngredientRow, "is_stashed">) =>
  Number(ingredient.is_stashed ?? 1) === 1;

export const newIngredient = (defaults: CalculatorDefaults = defaultCalculatorDefaults()): IngredientRow => ({
  id: `usr:${crypto.randomUUID()}`,
  name: "",
  manufacturer: "",
  kind: "Flavor",
  carrier: "PG",
  pg_pct: 100,
  vg_pct: 0,
  nic_strength_mg_ml: null,
  density_g_ml: defaults.densityFlavor,
  user_single_pct: null,
  user_recommended_pct: null,
  user_max_pct: null,
  steep_days: null,
  steep_days_max: null,
  vendor: null,
  purchase_date: null,
  purchase_cost: null,
  purchase_volume_ml: null,
  cost_per_ml: null,
  stock_ml: 0,
  low_stock_threshold_ml: null,
  storage_container_id: null,
  storage_position: null,
  url: null,
  shop_url: null,
  notes: null,
  rating: 0,
  is_active: 1,
  is_stashed: 1,
  category: null,
  categories_csv: null,
  atf_stats_json: null,
  atf_stats_updated_at: null
});

// Only offer repairs in an explicit edit of outputs made by the old base calculator.
export function ingredientEditDraft(row: IngredientRow): IngredientRow {
  if (!row.id.startsWith("nicmix:") || row.kind === "Flavor") return { ...row };
  let pg = row.pg_pct;
  let vg = row.vg_pct;
  if (Math.abs(Math.abs(pg + vg - 100) - 0.01) < 1e-8) {
    // The old calculator rounded both sides to hundredths independently.
    if (pg === 100) pg = Number((100 - vg).toFixed(2));
    else vg = Number((100 - pg).toFixed(2));
  }
  const mislabeled =
    (row.kind === "PG" && row.pg_pct >= 99.95 && vg > 0) ||
    (row.kind === "VG" && row.vg_pct >= 99.95 && pg > 0);
  return {
    ...row,
    pg_pct: pg,
    vg_pct: vg,
    kind: mislabeled ? baseIngredientKind(pg, vg, row.nic_strength_mg_ml ?? 0) : row.kind,
    carrier: ingredientCarrier(pg, vg)
  };
}

export function prepareIngredient(draft: IngredientRow) {
  const next = { ...draft };
  next.carrier = ingredientCarrier(next.pg_pct, next.vg_pct);
  if (next.kind !== "Nicotine") next.nic_strength_mg_ml = null;
  if (next.kind !== "Flavor") {
    next.user_single_pct = null;
    next.user_recommended_pct = null;
    next.user_max_pct = null;
    next.steep_days = null;
    next.steep_days_max = null;
  } else if (
    [next.steep_days, next.steep_days_max].every(
      (value) => value === null || (Number.isInteger(value) && value >= 0)
    )
  ) {
    const range = normalizeIngredientSteepRange(next.steep_days, next.steep_days_max);
    next.steep_days = range.steepDays;
    next.steep_days_max = range.steepDaysMax;
  }
  if (!next.storage_container_id) next.storage_position = null;
  next.category = next.categories_csv?.split(",").filter(Boolean)[0] ?? null;
  return ingredientWriteRowSchema.safeParse(next);
}

const usageCache = new WeakMap<
  IngredientRow,
  { average: number | null; minimum: number | null; maximum: number | null }
>();
export function atfUsage(row: IngredientRow): {
  average: number | null;
  minimum: number | null;
  maximum: number | null;
} {
  const previous = usageCache.get(row);
  if (previous) return previous;
  const stats =
    row.kind === "Flavor" && row.atf_summary && atfStatsMatchIngredient(row, row.atf_summary)
      ? row.atf_summary
      : readAtfUsageCache(row);
  const result = {
    average: stats?.averagePercent ?? null,
    minimum: stats?.recMinPercent ?? null,
    maximum: stats?.recMaxPercent ?? null
  };
  usageCache.set(row, result);
  return result;
}
