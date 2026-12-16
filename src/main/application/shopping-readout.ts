import type { IngredientRow, ShoppingListRow } from "../../shared/types";
import { roundTo } from "../../shared/utils/math";
import { resolveStorageLocations } from "../../shared/storage-location";

export function shoppingPrice(
  snapshot: Pick<IngredientRow, "cost_per_ml" | "purchase_cost" | "purchase_volume_ml">
) {
  if (snapshot.cost_per_ml !== null) return snapshot.cost_per_ml;
  if (
    snapshot.purchase_cost === null ||
    snapshot.purchase_volume_ml === null ||
    snapshot.purchase_volume_ml <= 0
  )
    return null;
  const price = snapshot.purchase_cost / snapshot.purchase_volume_ml;
  return Number.isFinite(price) && price >= 0 ? roundTo(price, 6) : null;
}

export function shoppingStock(row: ShoppingListRow, linked: IngredientRow | null | undefined) {
  const stock = linked?.stock_ml ?? row.stock_ml;
  return stock === null || !Number.isFinite(stock) ? null : roundTo(Math.max(0, stock), 3);
}
export function shoppingLocations(row: ShoppingListRow, linked: IngredientRow | null | undefined) {
  return resolveStorageLocations(linked?.package_management_enabled === 1 ? linked : row);
}
