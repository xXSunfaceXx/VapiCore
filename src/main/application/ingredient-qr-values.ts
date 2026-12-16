import { atfFlavorSlugFromUrl } from "../../shared/atf-identity";
import { createImportedIngredientId } from "../../shared/flavor-identity";
import {
  ingredientQrFields,
  type IngredientQrField,
  type IngredientQrExport,
  type IngredientQrPayload
} from "../../shared/application/ingredient-qr";
import { PG_DENSITY_G_PER_ML } from "../../shared/constants";
import type { IngredientRow } from "../../shared/types";
import type { VapiDB } from "../db";
import { ExchangeError } from "./exchange-error";

export function readIngredientQr(db: VapiDB, id: string, fields: readonly IngredientQrField[]) {
  const row = db.getIngredient(id);
  if (row?.is_stashed !== 1) throw new ExchangeError("EXCHANGE_EXPIRED");
  const url = row.kind === "Flavor" && atfFlavorSlugFromUrl(row.url) ? row.url : null;
  const availableFields = ingredientQrFields.filter((field) =>
    field === "stockMl" ? row.stock_ml != null : url !== null
  );
  const payload: IngredientQrExport = {
    name: row.name,
    manufacturer: row.manufacturer,
    kind: row.kind,
    pgPct: row.pg_pct,
    vgPct: row.vg_pct,
    ...(row.kind === "Nicotine" && row.nic_strength_mg_ml != null
      ? { nicotineMgMl: row.nic_strength_mg_ml }
      : {}),
    ...(fields.includes("stockMl") && row.stock_ml != null ? { stockMl: row.stock_ml } : {}),
    ...(fields.includes("atfUrl") && url !== null ? { atfUrl: url } : {})
  };
  return { payload, availableFields };
}

export function ingredientFromQr(data: IngredientQrPayload): IngredientRow {
  return {
    id: createImportedIngredientId(),
    name: data.name,
    manufacturer: data.manufacturer,
    kind: data.kind,
    carrier: data.pgPct >= 99.999 ? "PG" : data.vgPct >= 99.999 ? "VG" : "Mixed",
    pg_pct: data.pgPct,
    vg_pct: data.vgPct,
    nic_strength_mg_ml: data.nicotineMgMl ?? null,
    // The receiving profile calculates the final density in prepareTemplateIngredients.
    density_g_ml: data.density ?? PG_DENSITY_G_PER_ML,
    user_single_pct: data.singlePct ?? null,
    user_recommended_pct: data.recommendedPct ?? null,
    user_max_pct: data.maxPct ?? null,
    steep_days: data.steepDays?.min ?? null,
    steep_days_max: data.steepDays?.max ?? null,
    vendor: data.vendor ?? null,
    purchase_date: data.purchaseDate ?? null,
    purchase_cost: data.purchaseCost ?? null,
    purchase_volume_ml: data.purchaseVolumeMl ?? null,
    cost_per_ml: data.costPerMl ?? null,
    stock_ml: data.stockMl ?? 0,
    low_stock_threshold_ml: data.lowStockMl ?? null,
    notes: data.note ?? null,
    rating: data.rating ?? 0,
    tags_csv: data.tags ?? null,
    url: data.atfUrl ?? null,
    shop_url: data.shopUrl ?? null,
    is_active: 1,
    is_stashed: 1,
    category: null,
    categories_csv: null,
    atf_stats_json: null,
    atf_stats_updated_at: null
  };
}
