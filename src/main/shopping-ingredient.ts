import { randomUUID } from "node:crypto";
import type { IngredientRow, ShoppingListRow } from "../shared/types";
import type { VapiDB } from "./db";
import { ingredientRowSchema } from "../shared/contracts/database-records";
import { PG_DENSITY_G_PER_ML } from "../shared/constants";
import { flavorIdentityMatches } from "../shared/flavor-identity";
import { buildAtfFlavorUrlFromSlug } from "./atf-flavor-url";
import { normalizeIdentityText } from "../shared/utils/text-normalize";
import { normalizeManufacturerIdentityKey } from "../shared/manufacturer";

export const shoppingIdentityMatches = (
  left: Pick<ShoppingListRow, "name" | "manufacturer">,
  right: Pick<ShoppingListRow, "name" | "manufacturer">
) => flavorIdentityMatches(left, right);

const sanitizeAtfSeedFields = (snapshot: IngredientRow): IngredientRow => ({
  ...snapshot,
  user_single_pct: null,
  user_recommended_pct: null,
  user_max_pct: null,
  steep_days: null,
  steep_days_max: null,
  atf_stats_json: null,
  atf_stats_updated_at: null
});

export const parseShoppingIngredientSnapshot = (row: ShoppingListRow): IngredientRow => {
  try {
    const raw = JSON.parse(row.ingredient_snapshot_json) as unknown;
    return ingredientRowSchema.parse(raw);
  } catch {
    const fallbackCarrier: IngredientRow["carrier"] = "PG";
    const fallbackName = String(row.name ?? "").trim() || "Flavor";
    const fallbackManufacturer = String(row.manufacturer ?? "").trim() || "ATF";
    return {
      id: `shopping:${normalizeManufacturerIdentityKey(fallbackManufacturer)}:${normalizeIdentityText(fallbackName) || "flavor"}`,
      name: fallbackName,
      manufacturer: fallbackManufacturer,
      kind: "Flavor",
      carrier: fallbackCarrier,
      pg_pct: 100,
      vg_pct: 0,
      nic_strength_mg_ml: null,
      density_g_ml: PG_DENSITY_G_PER_ML,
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
      stock_ml: row.stock_ml,
      low_stock_threshold_ml: null,
      storage_container_id: row.storage_container_id ?? null,
      storage_position: row.storage_position ?? null,
      url: row.atf_slug ? buildAtfFlavorUrlFromSlug(row.atf_slug) : null,
      shop_url: row.shop_url,
      notes: null,
      rating: 0,
      is_active: 1,
      is_stashed: 0,
      category: null,
      categories_csv: null,
      atf_stats_json: null,
      atf_stats_updated_at: null
    };
  }
};

export const resolveShoppingIngredient = (
  db: VapiDB,
  row: ShoppingListRow,
  preserveIngredientPrice = false
) => {
  const snapshot = parseShoppingIngredientSnapshot(row);
  const linked = row.linked_ingredient_id ? db.getIngredient(row.linked_ingredient_id) : null;
  const existing = linked && shoppingIdentityMatches(row, linked) ? linked : db.findShoppingIngredient(row);
  const fromAtf = Number(row.atf_flavor_id) > 0;
  const seed = existing ?? (fromAtf ? sanitizeAtfSeedFields(snapshot) : snapshot);
  const price = preserveIngredientPrice ? existing : snapshot;
  const ingredient: IngredientRow = {
    ...seed,
    id: existing?.id ?? `ing:${randomUUID()}`,
    name: existing?.name ?? row.name,
    manufacturer: existing?.manufacturer ?? row.manufacturer,
    purchase_cost: price?.purchase_cost ?? null,
    purchase_volume_ml: price?.purchase_volume_ml ?? null,
    cost_per_ml: price?.cost_per_ml ?? null,
    shop_url: row.shop_url,
    storage_container_id: row.storage_container_id ?? null,
    storage_position: row.storage_container_id ? (row.storage_position ?? null) : null,
    stock_ml: existing?.stock_ml ?? 0,
    is_stashed: 1,
    is_active: 1
  };
  return { ingredient, createdIngredient: !existing, existing };
};
