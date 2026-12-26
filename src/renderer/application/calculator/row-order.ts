import { createEffect, createMemo, createSignal, on } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { TableLayout } from "../../table-layout";
import type { CalculationRow } from "./model";
import type { CalculatorStore } from "./store";

export function createCalculatorRowOrder(store: () => Pick<CalculatorStore, "preview" | "draft" | "saved">) {
  const [rows, setRows] = createStore<CalculationRow[]>([]);
  createEffect(() => setRows(reconcile(store().preview().rows, { key: "id" })));
  const [sort, setSort] = createSignal<TableLayout["sort"]>(null);
  const [lineOrder, setLineOrder] = createSignal<readonly string[]>([]);
  const reset = () => {
    setLineOrder([]);
    setSort(null);
  };
  const sourceId = createMemo(() => store().draft().source?.id);
  createEffect(
    on(sourceId, () => {
      if (!store().saved()) reset();
    })
  );
  createEffect(
    on(
      () => new Set(rows.map((row) => row.id)),
      (ids) => {
        if (!lineOrder().some((id) => ids.has(id))) reset();
      }
    )
  );
  // Keep the order chosen at the header click while editing percentages.
  const displayRows = createMemo(() => {
    const remaining = new Map(rows.filter((row) => !row.base).map((row) => [row.id, row]));
    const ordered = rows.filter((row) => row.base);
    for (const id of lineOrder()) {
      const row = remaining.get(id);
      if (row) ordered.push(row);
      remaining.delete(id);
    }
    return [...ordered, ...remaining.values()];
  });
  const sortIngredients = (next: NonNullable<TableLayout["sort"]>) => {
    if (next.id !== "percent") return;
    const lines = displayRows().filter((row) => !row.base);
    const flavors = lines
      .filter((row) => row.kind === "Flavor")
      .sort((left, right) => next.direction * (left.percent - right.percent));
    let index = 0;
    setLineOrder(lines.map((row) => (row.kind === "Flavor" ? flavors[index++]!.id : row.id)));
    setSort(next);
  };
  return { rows, displayRows, sort, sortIngredients };
}
