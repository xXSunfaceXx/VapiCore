import type { ShoppingSummary } from "../../../shared/application/list-actions-contract";
import type { ListFilters, ShoppingStockFilter } from "../../../shared/application/list-state-contract";
import { matchesSearch, matchesStorage } from "../lists/filters";

export type ShoppingStorage = { id: string; name: string; code: string };

export function matchesShoppingStock(stock: number | null, filter: ShoppingStockFilter | undefined) {
  if (!filter) return true;
  const quantity = stock ?? 0;
  if (filter === "empty") return quantity <= 0;
  if (filter === "low") return quantity > 0 && quantity <= 10;
  return quantity > 10;
}

export function shoppingSearchText(row: ShoppingSummary, containers: ReadonlyMap<string, ShoppingStorage>) {
  return [
    row.manufacturer,
    row.name,
    row.shop_url,
    ...(row.storage_locations ?? []).map((assignment) => {
      const container = containers.get(assignment.storage_container_id);
      return [
        container?.name,
        [container?.code || container?.name || assignment.storage_container_id, assignment.storage_position]
          .filter(Boolean)
          .join("-")
      ]
        .filter(Boolean)
        .join(" ");
    })
  ]
    .filter(Boolean)
    .join(" ");
}

export function matchesShoppingFilters(
  row: ShoppingSummary,
  filters: ListFilters["shopping"],
  searchText: string
) {
  return (
    (!filters.manufacturer ||
      row.manufacturer.trim().toLowerCase() === filters.manufacturer.trim().toLowerCase()) &&
    matchesShoppingStock(row.stock_ml, filters.stock) &&
    matchesStorage(
      (row.storage_locations ?? []).map((assignment) => assignment.storage_container_id),
      filters.storage ?? ""
    ) &&
    matchesSearch(searchText, filters.query)
  );
}
