import { ingredientWriteRowSchema } from "../shared/contracts/database-records";
import { encodeUserError } from "../shared/user-error";
import type { IngredientRow } from "../shared/types";
import { canonicalFlavorKey, indexFlavorIdentities } from "../shared/flavor-identity";

export const templateIngredientIdentity = (row: Pick<IngredientRow, "kind" | "manufacturer" | "name">) =>
  JSON.stringify([row.kind, canonicalFlavorKey(row.manufacturer, row.name)]);

function templatePrices(existing: IngredientRow, incoming: IngredientRow) {
  const cost = existing.purchase_cost ?? incoming.purchase_cost;
  const volume = existing.purchase_volume_ml ?? incoming.purchase_volume_ml;
  const ratio = cost !== null && volume !== null && volume > 0 ? cost / volume : null;
  // Preserve an explicit unit price rather than attaching an incompatible purchase pair.
  if (existing.cost_per_ml !== null && ratio !== null && Math.abs(existing.cost_per_ml - ratio) > 1e-9)
    return {
      purchase_cost: existing.purchase_cost,
      purchase_volume_ml: existing.purchase_volume_ml,
      cost_per_ml: existing.cost_per_ml
    };
  return {
    purchase_cost: cost,
    purchase_volume_ml: volume,
    cost_per_ml: existing.cost_per_ml ?? ratio ?? incoming.cost_per_ml
  };
}

/** Add owned ingredients without replacing existing private records or recipe identities. */
export function planIngredientImport(
  existingRows: IngredientRow[],
  candidates: IngredientRow[],
  excludeStock = false,
  fillMissingTemplateFields = false
) {
  const byId = new Map(existingRows.map((row) => [row.id, row]));
  const identity = fillMissingTemplateFields
    ? templateIngredientIdentity
    : (row: IngredientRow) => canonicalFlavorKey(row.manufacturer, row.name);
  const byIdentity = fillMissingTemplateFields
    ? new Map<string, IngredientRow | null>()
    : indexFlavorIdentities(existingRows);
  if (fillMissingTemplateFields) {
    for (const row of existingRows) {
      const key = identity(row);
      byIdentity.set(key, byIdentity.has(key) ? null : row);
    }
  }
  const seenIds = new Set<string>();
  const seenIdentities = new Set<string>();
  const rows: IngredientRow[] = [];
  let skippedExisting = 0;
  let skippedDuplicateInBatch = 0;
  let stockCount = 0;
  let stockMl = 0;

  for (const incoming of candidates) {
    const key = identity(incoming);
    const direct = byId.get(incoming.id);
    const existing = direct ?? byIdentity.get(key);
    if (
      (key && byIdentity.has(key) && byIdentity.get(key) === null) ||
      (direct && identity(direct) !== key) ||
      (existing && (existing.is_stashed === 1 || incoming.is_stashed !== 1))
    ) {
      skippedExisting++;
      continue;
    }
    const id = existing?.id ?? incoming.id;
    if (seenIds.has(id) || (key && seenIdentities.has(key))) {
      skippedDuplicateInBatch++;
      continue;
    }
    seenIds.add(id);
    if (key) seenIdentities.add(key);

    // Previously recorded quantities are never replaced, even when import stock is excluded.
    const keepStock = existing && Number(existing.stock_ml) > 0;
    const importedStock = keepStock ? 0 : Math.max(0, Number(incoming.stock_ml) || 0);
    if (importedStock > 0) {
      stockCount++;
      stockMl += importedStock;
    }
    const stock = excludeStock
      ? (existing?.stock_ml ?? 0)
      : keepStock
        ? existing.stock_ml
        : (incoming.stock_ml ?? existing?.stock_ml ?? null);
    rows.push(
      existing
        ? {
            ...existing,
            ...(fillMissingTemplateFields
              ? {
                  user_single_pct: existing.user_single_pct ?? incoming.user_single_pct,
                  user_recommended_pct: existing.user_recommended_pct ?? incoming.user_recommended_pct,
                  user_max_pct: existing.user_max_pct ?? incoming.user_max_pct,
                  steep_days: existing.steep_days ?? incoming.steep_days,
                  steep_days_max: existing.steep_days_max ?? incoming.steep_days_max,
                  rating: existing.rating > 0 ? existing.rating : incoming.rating,
                  vendor: existing.vendor || incoming.vendor,
                  purchase_date: existing.purchase_date || incoming.purchase_date,
                  low_stock_threshold_ml: existing.low_stock_threshold_ml ?? incoming.low_stock_threshold_ml,
                  shop_url: existing.shop_url || incoming.shop_url,
                  tags_csv: existing.tags_csv || incoming.tags_csv,
                  categories_csv: existing.categories_csv || incoming.categories_csv,
                  category: existing.category || existing.categories_csv?.split(",")[0] || incoming.category,
                  ...(!existing.storage_container_id
                    ? {
                        storage_container_id: incoming.storage_container_id ?? null,
                        storage_position: incoming.storage_container_id
                          ? (incoming.storage_position ?? null)
                          : null
                      }
                    : {})
                }
              : {}),
            is_stashed: 1,
            is_active: 1,
            purchase_cost: existing.purchase_cost ?? incoming.purchase_cost,
            purchase_volume_ml: existing.purchase_volume_ml ?? incoming.purchase_volume_ml,
            cost_per_ml: existing.cost_per_ml ?? incoming.cost_per_ml,
            ...(fillMissingTemplateFields ? templatePrices(existing, incoming) : {}),
            notes: existing.notes || incoming.notes,
            url: existing.url || incoming.url,
            stock_ml: stock
          }
        : { ...incoming, stock_ml: stock }
    );
  }
  if (fillMissingTemplateFields) {
    for (const [index, row] of rows.entries()) {
      const checked = ingredientWriteRowSchema.safeParse(row);
      if (!checked.success)
        throw new Error(
          encodeUserError({
            code: "IMPORT_FIELD_INVALID",
            params: {
              row: index + 2,
              field: String(checked.error.issues[0]?.path[0] ?? "record")
            }
          })
        );
    }
  }
  return { rows, skippedExisting, skippedDuplicateInBatch, stockCount, stockMl };
}
