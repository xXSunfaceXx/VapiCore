export type ColumnDefinition = { id: string; weight: number; preferredWidth?: number; grow?: number };
export const tableDensities = ["tiny", "small", "medium", "large"] as const;
export type TableDensity = (typeof tableDensities)[number];
export type TableLayout = {
  density?: TableDensity;
  sizing?: "content";
  order: readonly string[];
  hidden: readonly string[];
  weights: Readonly<Record<string, number>>;
  sort: { id: string; direction: 1 | -1 } | null;
};

export const emptyTableLayout = (): TableLayout => ({
  order: [],
  hidden: [],
  weights: {},
  sort: null
});

export function orderedColumnIds(columns: readonly ColumnDefinition[], order: readonly string[]) {
  const known = new Set(columns.map((column) => column.id));
  return [...new Set([...order.filter((id) => known.has(id)), ...known])];
}

export function visibleColumnIds(columns: readonly ColumnDefinition[], layout: TableLayout) {
  const ordered = orderedColumnIds(columns, layout.order);
  const visible = ordered.filter((id) => !layout.hidden.includes(id));
  return visible.length ? visible : ordered.slice(0, 1);
}

export function columnWeight(column: ColumnDefinition, layout: TableLayout) {
  const custom = layout.weights[column.id];
  if (typeof custom === "number" && Number.isFinite(custom) && custom > 0) return custom;
  if (layout.sizing === "content" && column.preferredWidth) return column.preferredWidth;
  return Number.isFinite(column.weight) && column.weight > 0 ? column.weight : 1;
}

export function contentColumnBudget(columns: readonly ColumnDefinition[], layout: TableLayout) {
  if (
    !columns.length ||
    (layout.sizing !== "content" && Object.keys(layout.weights).length) ||
    !columns.every((column) => column.preferredWidth && column.preferredWidth > 0)
  )
    return null;
  const basis = columns.reduce((total, column) => total + column.preferredWidth!, 0);
  const grow = columns.reduce((total, column) => total + (column.grow ?? 0), 0);
  return {
    basis,
    share: (column: ColumnDefinition) =>
      grow > 0 ? (column.grow ?? 0) / grow : column.preferredWidth! / basis
  };
}

export function moveTableColumn(
  columns: readonly ColumnDefinition[],
  layout: TableLayout,
  source: string,
  target: string
): TableLayout {
  const order = orderedColumnIds(columns, layout.order);
  const sourceIndex = order.indexOf(source);
  const targetIndex = order.indexOf(target);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return layout;
  order.splice(sourceIndex, 1);
  order.splice(targetIndex, 0, source);
  return { ...layout, order };
}

export function setColumnVisible(
  columns: readonly ColumnDefinition[],
  layout: TableLayout,
  id: string,
  visible: boolean
): TableLayout {
  if (!columns.some((column) => column.id === id)) return layout;
  const hidden = new Set(layout.hidden);
  if (visible) hidden.delete(id);
  else hidden.add(id);
  if (columns.every((column) => hidden.has(column.id))) return layout;
  return { ...layout, hidden: [...hidden] };
}

export function resizeColumnPair(
  columns: readonly ColumnDefinition[],
  layout: TableLayout,
  first: string,
  second: string,
  firstPixels: number,
  secondPixels: number,
  delta: number
): TableLayout {
  const left = columns.find((column) => column.id === first);
  const right = columns.find((column) => column.id === second);
  const totalPixels = firstPixels + secondPixels;
  if (!left || !right || first === second || ![firstPixels, secondPixels, delta].every(Number.isFinite)) {
    return layout;
  }
  if (firstPixels <= 0 || secondPixels <= 0) return layout;
  const minimum = Math.min(28, totalPixels / 3);
  const nextPixels = Math.min(totalPixels - minimum, Math.max(minimum, firstPixels + delta));
  const totalWeight = columnWeight(left, layout) + columnWeight(right, layout);
  const nextWeight = (nextPixels / totalPixels) * totalWeight;
  return {
    ...layout,
    weights: { ...layout.weights, [first]: nextWeight, [second]: totalWeight - nextWeight }
  };
}
