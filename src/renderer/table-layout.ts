export type ColumnDefinition = {
  id: string;
  weight: number;
  preferredWidth?: number;
  grow?: number;
  minWidth?: number;
  /** Target for tight layouts, separate from the manual resize limit. */
  fitWidth?: number;
  legacyLimit?: number;
  compactWidth?: number;
};
export const tableDensities = ["tiny", "small", "medium", "large"] as const;
export type TableDensity = (typeof tableDensities)[number];
export type TableLayout = {
  density?: TableDensity;
  sizing?: "content";
  order: readonly string[];
  hidden: readonly string[];
  weights: Readonly<Record<string, number>>;
  widths?: Readonly<Record<string, number>>;
  /** Shares of the space left after all preferred widths fit. */
  stretch?: Readonly<Record<string, number>>;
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

function boundedWidth(width: number, minimum = 28) {
  return Math.min(4096, Math.max(minimum, width));
}

export function savedWidth(column: ColumnDefinition, layout: TableLayout) {
  const width = layout.widths?.[column.id];
  return width && Number.isFinite(width)
    ? boundedWidth(width, column.preferredWidth ? 28 : column.minWidth)
    : undefined;
}

// Old layouts saved proportions, sometimes for all columns at once. Keep useful
// extra space, but don't carry a squeezed neighbour into a smaller window.
function automaticBase(column: ColumnDefinition, layout: TableLayout) {
  if (column.compactWidth) return column.compactWidth;
  const base = column.preferredWidth!;
  const weight = layout.weights[column.id];
  if (!weight || !Number.isFinite(weight)) return base;
  const old = layout.sizing === "content" ? weight : (base * weight) / column.weight;
  return Math.max(base, Math.min(old, 2 * base, column.legacyLimit ?? Infinity));
}

// Prefer text columns. A fully customized list still needs somewhere for
// extra space to go, even when only one data column remains visible.
function stretchShares(
  columns: readonly ColumnDefinition[],
  layout: TableLayout,
  previous?: Readonly<Record<string, number>>
): Record<string, number> {
  const active = columns.filter(({ id }) => previous?.[id]);
  if (active.length && previous) {
    const total = active.reduce((sum, { id }) => sum + previous[id]!, 0);
    return Object.fromEntries(active.map(({ id }) => [id, previous[id]! / total]));
  }
  const regular = columns.filter((column) => column.grow !== 0);
  const eligible = regular.length ? regular : columns;
  const automatic = eligible.filter((column) => savedWidth(column, layout) === undefined);
  const candidates = automatic.length ? automatic : eligible;
  const flexible = candidates.filter((column) => column.grow);
  const targets = flexible.length ? flexible : candidates;
  const weight = (column: ColumnDefinition) => column.grow || column.weight || 1;
  const total = targets.reduce((sum, column) => sum + weight(column), 0);
  return Object.fromEntries(targets.map((column) => [column.id, weight(column) / total]));
}

export function contentColumnBudget(columns: readonly ColumnDefinition[], layout: TableLayout) {
  if (!columns.length || !columns.every((column) => column.compactWidth || column.preferredWidth))
    return null;
  const data = columns.filter((column) => !column.compactWidth);
  const reserved = columns.reduce((sum, column) => sum + (column.compactWidth ?? 0), 0);
  const shares = stretchShares(data, layout, layout.stretch);
  const share = (id: string) => shares[id] ?? 0;
  const last = Object.keys(layout.widths ?? {}).at(-1);
  // CSS handles window and zoom changes. Give up space in automatic columns
  // first, then in saved columns, and finally in the column being adjusted.
  const bands: [number, number, number] = [0, 0, 0];
  const sizes = new Map(
    data.map((column) => {
      const saved = savedWidth(column, layout);
      const base = saved ?? automaticBase(column, layout);
      const band = column.id === last ? 2 : saved === undefined ? 0 : 1;
      const compact = Math.min(base, column.fitWidth ?? (column.minWidth ?? 28) * 0.7);
      const room = base - compact;
      bands[band] += room;
      return [column.id, { base, compact, room, band }] as const;
    })
  );
  const compactTotal = data.reduce((sum, column) => sum + sizes.get(column.id)!.compact, 0);
  const preferred = data.reduce((sum, column) => sum + sizes.get(column.id)!.base, reserved);
  return {
    preferred,
    width(column: ColumnDefinition, selection: number) {
      if (column.compactWidth) return `${column.compactWidth}px`;
      const { base, compact, room, band } = sizes.get(column.id)!;
      const start = preferred + selection - bands.slice(0, band).reduce((a, b) => a + b, 0);
      const parts = [`${base}px`];
      if (share(column.id))
        parts.push(`+ max(0px, 100cqw - ${preferred + selection}px) * ${share(column.id)}`);
      if (room) parts.push(`- clamp(0px, ${start}px - 100cqw, ${bands[band]}px) * ${room / bands[band]}`);
      // Even below the compact sizes, keep every visible column on screen.
      parts.push(`- max(0px, ${compactTotal + reserved + selection}px - 100cqw) * ${compact / compactTotal}`);
      return `calc(${parts.join(" ")})`;
    },
    // Keep the divider under the pointer by using space on its right first.
    // Only the surplus is shared. Base sizes never depend on the viewport.
    resize(id: string, width: number, available: number) {
      const index = data.findIndex((column) => column.id === id);
      const left = data.slice(0, index);
      const right = data.slice(index + 1);
      const free = available - preferred;
      const remaining = free + sizes.get(id)!.base - width;
      if (!right.length || remaining <= 0) return stretchShares([...left, ...right], layout, shares);

      const leftShare = left.reduce((sum, col) => sum + share(col.id), 0);
      const keep = Math.min(1, (Math.max(0, free) * leftShare) / remaining);
      const next: Record<string, number> = {};
      if (keep > 0) {
        for (const col of left) if (share(col.id)) next[col.id] = (share(col.id) / leftShare) * keep;
      }
      if (keep < 1) {
        for (const [key, fraction] of Object.entries(stretchShares(right, layout, shares)))
          next[key] = fraction * (1 - keep);
      }
      return next;
    }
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
  return { ...layout, hidden: [...hidden], stretch: undefined };
}

export function resizeColumn(
  column: ColumnDefinition,
  layout: TableLayout,
  pixels: number,
  delta: number,
  budget?: NonNullable<ReturnType<typeof contentColumnBudget>> | null,
  available = 0
): TableLayout {
  if (column.compactWidth || pixels <= 0 || !Number.isFinite(pixels + delta) || !delta) return layout;
  // A displayed column can already be narrower than its normal drag limit.
  const minimum = column.minWidth ?? 28;
  const width = boundedWidth(pixels + delta, budget && pixels < minimum ? 28 : minimum);
  if (width === pixels || (delta < 0 && width > pixels)) return layout;
  // Keep the most recent field last for local tables with no automatic fields left.
  const widths = { ...layout.widths };
  delete widths[column.id];
  widths[column.id] = width;
  return { ...layout, widths, stretch: budget?.resize(column.id, width, available) };
}
