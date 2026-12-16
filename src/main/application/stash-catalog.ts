import type { VapiDB } from "../db";
import type { CatalogQuery, StashCatalogRow } from "../../shared/application/catalog-contract";
import { catalogResultSchema } from "../../shared/application/catalog-contract";
import { canonicalFlavorKey } from "../../shared/flavor-identity";
import { normalizeTextWords } from "../../shared/utils/text-normalize";
import { roundTo } from "../../shared/utils/math";

export function searchStashCatalog(db: VapiDB, request: CatalogQuery) {
  const ingredients = db.listIngredients().filter((row) => row.is_stashed === 1);
  if (ingredients.length > 100000) throw new Error("CATALOG_UNAVAILABLE");
  const shopping = db.listShoppingList();
  const linked = new Set(shopping.map((row) => row.linked_ingredient_id));
  const known = new Set(shopping.map((row) => canonicalFlavorKey(row.manufacturer, row.name)));
  const query = normalizeTextWords(request.query);
  const manufacturer = request.manufacturer?.trim().toLowerCase();
  const rows: StashCatalogRow[] = ingredients
    .filter(
      (row) =>
        !linked.has(row.id) &&
        !known.has(canonicalFlavorKey(row.manufacturer, row.name)) &&
        (!manufacturer || row.manufacturer.trim().toLowerCase() === manufacturer) &&
        (!query || normalizeTextWords(row.manufacturer + " " + row.name).includes(query))
    )
    .map((row) => ({
      ingredientId: row.id,
      revision: row.row_revision!,
      name: row.name,
      manufacturer: row.manufacturer,
      stockMl: row.stock_ml === null ? null : roundTo(Math.max(0, row.stock_ml), 3),
      owned: true,
      inShopping: false
    }));
  const collator = new Intl.Collator(request.language, { sensitivity: "base", numeric: true });
  rows.sort((left, right) => {
    const sort = request.sort;
    const difference = sort
      ? (sort.id === "stock"
          ? (left.stockMl ?? -1) - (right.stockMl ?? -1)
          : collator.compare(left[sort.id], right[sort.id])) * sort.direction
      : collator.compare(left.manufacturer, right.manufacturer) || collator.compare(left.name, right.name);
    return difference || collator.compare(left.ingredientId, right.ingredientId);
  });
  const total = rows.length;
  const offset = total
    ? Math.min(request.offset, Math.floor((total - 1) / request.limit) * request.limit)
    : 0;
  return catalogResultSchema.parse({
    rows: rows.slice(offset, offset + request.limit),
    total,
    offset,
    manufacturers: [...new Set(ingredients.map((row) => row.manufacturer.trim()).filter(Boolean))].sort(
      collator.compare
    ),
    catalogCount: 0,
    source: "stash",
    sourceUpdatedAt: null
  });
}
