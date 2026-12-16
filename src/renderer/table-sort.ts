import type { TableColumn } from "./components/DataTable";
import type { TableLayout } from "./table-layout";
export function sortTableRows<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
  sort: TableLayout["sort"],
  language: string
): readonly Row[] {
  const column = columns.find((entry) => entry.id === sort?.id);
  if (!column || !sort) return rows;
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: "base" });
  const value = column.sortValue ?? column.value;
  return rows
    .map((row) => ({ row, key: value(row) }))
    .sort(
      (first, second) =>
        sort.direction *
        (typeof first.key === "number" && typeof second.key === "number"
          ? first.key - second.key
          : collator.compare(String(first.key), String(second.key)))
    )
    .map((entry) => entry.row);
}
