import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  useContext,
  type JSX
} from "solid-js";
import { DrawerTableSizing, tableHeaderWidth, drawerRequiredWidth } from "./drawer-sizing";
import type { LabelKey, Language } from "../labels";
import {
  columnWeight,
  contentColumnBudget,
  emptyTableLayout,
  resizeColumn,
  savedWidth,
  type ColumnDefinition,
  visibleColumnIds,
  type TableLayout
} from "../table-layout";
import { TableSelectionCheckbox } from "./TableSelectionCheckbox";
import { Icon } from "./Icon";
import { sortTableRows } from "../table-sort";
import type { TableScrollState } from "../table-scroll";
import { tableSummary } from "../table-summary";

export type TableColumn<Row> = ColumnDefinition & {
  label: string;
  width?: number;
  value: (row: Row) => string | number;
  title?: (row: Row) => string;
  sortValue?: (row: Row) => string | number;
  sortable?: boolean;
  initialSortDirection?: 1 | -1;
  content?: (row: Row) => JSX.Element;
  summaryContent?: (value: string) => JSX.Element;
};

type DataTableProps<Row> = {
  label: string;
  scrollState?: TableScrollState;
  scrollRef?: (element: HTMLDivElement) => void;
  scrollReady?: boolean;
  tableKey?: string;
  rows: readonly Row[];
  columns: readonly TableColumn<Row>[];
  rowId: (row: Row) => string;
  language: Language;
  text: (key: LabelKey) => string;
  layout?: TableLayout;
  onLayout?: (layout: TableLayout, tableKey?: string) => void;
  /** With a sort callback, the caller supplies rows in their display order. */
  onSort?: (sort: NonNullable<TableLayout["sort"]>) => void;
  fixedWidths?: boolean;
  fitColumnHeaders?: boolean;
  selection?: ReadonlySet<string>;
  selectionRows?: readonly Row[];
  onSelection?: (selection: Set<string>) => void;
  onContextMenu?: (row: Row, position: { x: number; y: number }) => void;
  onDragStart?: (row: Row, event: DragEvent) => void;
  onRowActivate?: (row: Row) => void;
  summary?: Readonly<Record<string, string>>;
  summaryLabel?: string;
  emptyText?: string;
  rowHighlight?: (row: Row) => { background: string; description: string } | undefined;
};

export function DataTable<Row>(props: DataTableProps<Row>) {
  const [localLayout, setLocalLayout] = createSignal(emptyTableLayout());
  const [resizePreview, setResizePreview] = createSignal<TableLayout>();
  const layout = () => resizePreview() ?? props.layout ?? localLayout();
  const updateLayout = (next: TableLayout) => {
    if (props.onLayout) props.onLayout(next, props.tableKey);
    else setLocalLayout(next);
  };
  const [resizing, setResizing] = createSignal<string | null>(null);
  let viewport!: HTMLDivElement;
  let table!: HTMLTableElement;
  const reportDrawerSize = useContext(DrawerTableSizing);
  const [drawerTableWidth, setDrawerTableWidth] = createSignal<number>();
  const visibleColumns = createMemo(() => {
    const lookup = new Map(props.columns.map((column) => [column.id, column]));
    const current = layout();
    return visibleColumnIds(props.columns, current).map((id) => lookup.get(id)!);
  });
  const sort = () => layout().sort;
  const sortKey = createMemo(() => JSON.stringify(sort() ?? null));
  const summaryCells = createMemo(() =>
    props.summary ? tableSummary(visibleColumns(), props.summary, props.summaryLabel) : []
  );
  let suppressSortUntil = 0;
  let stopResize: ((cancel: boolean) => void) | undefined;
  let selectAll: HTMLInputElement | undefined;
  const weightTotal = createMemo(() => {
    const current = layout();
    return visibleColumns().reduce(
      (total, column) => total + (column.compactWidth ? 0 : columnWeight(column, current)),
      0
    );
  });
  const compactWidth = () => visibleColumns().reduce((sum, column) => sum + (column.compactWidth ?? 0), 0);
  if (reportDrawerSize) {
    createEffect(
      on(
        () => ({
          columns: visibleColumns(),
          layout: layout(),
          language: props.language,
          selection: props.selection !== undefined
        }),
        ({ columns, layout: current, selection }) => {
          const total = columns.reduce(
            (sum, column) => sum + (column.compactWidth ? 0 : columnWeight(column, current)),
            0
          );
          const shares = columns.map((column) =>
            column.compactWidth ? 0 : columnWeight(column, current) / total
          );
          const reserved = columns.reduce((sum, column) => sum + (column.compactWidth ?? 0), 0);
          // Recalculate only on semantic column/density/language changes, never on resize feedback.
          const frame = requestAnimationFrame(() => {
            if (!table.isConnected) return;
            const width = tableHeaderWidth(table, shares, selection, reserved);
            setDrawerTableWidth(width);
            reportDrawerSize(table, drawerRequiredWidth(table, width));
          });
          onCleanup(() => cancelAnimationFrame(frame));
        }
      )
    );
    onCleanup(() => reportDrawerSize(table, null));
  }
  const selectionWidth = () => (props.selection === undefined ? 0 : 28);
  const contentBudget = createMemo(() =>
    props.fixedWidths || props.fitColumnHeaders || reportDrawerSize
      ? null
      : contentColumnBudget(visibleColumns(), layout())
  );
  const customized = createMemo(
    () =>
      !props.fixedWidths &&
      visibleColumns().some((column) => !column.compactWidth && savedWidth(column, layout()) !== undefined)
  );
  // Detail tables initially use intrinsic layout. Capture their actual proportions
  // once at the first resize, so switching to fixed layout does not move siblings.
  const [detailWidths, setDetailWidths] = createSignal<ReadonlyMap<string, string>>();
  const resizeStartWidth = (handle: HTMLElement) => {
    const header = handle.closest("th");
    if (!header) return;
    if (props.fitColumnHeaders && !customized()) {
      const total = table.getBoundingClientRect().width;
      if (!total) return;
      const widths = new Map<string, string>();
      for (const cell of table.querySelectorAll<HTMLElement>("thead th[data-column-id]")) {
        const width = cell.getBoundingClientRect().width;
        widths.set(cell.dataset.columnId!, `max(${width}px, ${(100 * width) / total}cqw)`);
      }
      setDetailWidths(widths);
    }
    return header.getBoundingClientRect().width;
  };
  const baseWidth = (column: TableColumn<Row>) => {
    if (column.compactWidth) return `${column.compactWidth}px`;
    if (props.fixedWidths) return column.width === undefined ? "auto" : `${column.width}px`;
    const budget = contentBudget();
    if (budget) return budget.width(column, selectionWidth());
    const saved = savedWidth(column, layout());
    if (saved !== undefined) return `${saved}px`;
    const share = columnWeight(column, layout()) / weightTotal();
    const reserved = compactWidth() + selectionWidth();
    if (customized()) {
      const detail = detailWidths()?.get(column.id);
      if (detail) return detail;
      // Percentages of the table itself would resize siblings when the table grows.
      const area = reportDrawerSize ? `max(100cqw, ${drawerTableWidth() ?? 0}px)` : "100cqw";
      return `calc((${area} - ${reserved}px) * ${share})`;
    }
    if (compactWidth()) return `calc(${share * 100}% - ${share * reserved}px)`;
    return props.selection === undefined ? `${share * 100}%` : `calc(${share * 100}cqw - ${share * 28}px)`;
  };
  // Weighted and intrinsically sized tables can also have a gap after a drag.
  // Give that gap to a data column instead of stretching controls and checkboxes.
  const remainder = createMemo(() => {
    if (contentBudget() || !customized()) return undefined;
    const columns = visibleColumns();
    const data = columns.filter((column) => !column.compactWidth);
    const current = layout();
    const last = Object.keys(current.widths ?? {}).at(-1);
    const target =
      data.findLast((column) => !savedWidth(column, current)) ??
      data.findLast((column) => column.id !== last) ??
      data.at(-1);
    const sum = [selectionWidth() + "px", ...columns.map(baseWidth)].join(" + ");
    return { target, sum };
  });
  const columnWidth = (column: TableColumn<Row>) => {
    const gap = remainder();
    const base = baseWidth(column);
    return gap?.target === column ? `calc(${base} + max(0px, 100cqw - (${gap.sum})))` : base;
  };
  const tableWidth = () =>
    contentBudget() ? "100%" : remainder() ? `max(100%, ${remainder()!.sum})` : undefined;
  const fixedWidth = () =>
    visibleColumns().reduce(
      (total, column) => total + (column.width ?? column.minWidth ?? 0),
      props.selection === undefined ? 0 : 28
    ) + "px";
  let restoringScroll = false;
  let restoreFrame = 0;
  let restoredScroll: { state: TableScrollState; version: number } | undefined;
  const captureScroll = () => {
    // A reset can precede cleanup before its restoration effect has run.
    const state = props.scrollState;
    if (
      !restoringScroll &&
      props.scrollReady !== false &&
      state &&
      state === restoredScroll?.state &&
      state.version() === restoredScroll.version
    )
      state.capture(viewport);
  };
  createEffect(
    on(
      () => [props.scrollState, props.scrollState?.version(), props.scrollReady] as const,
      () => {
        if (restoreFrame) cancelAnimationFrame(restoreFrame);
        restoringScroll = true;
        const state = props.scrollState;
        if (props.scrollReady === false || !state) {
          restoringScroll = false;
          return;
        }
        const version = state.version();
        restoreFrame = requestAnimationFrame(() => {
          restoreFrame = 0;
          state.restore(viewport);
          restoredScroll = { state, version };
          restoringScroll = false;
        });
      }
    )
  );
  createEffect(on(sortKey, () => props.scrollState?.reset(), { defer: true }));
  onCleanup(() => {
    if (restoreFrame) cancelAnimationFrame(restoreFrame);
    if (viewport.isConnected) captureScroll();
  });
  const startResize = (column: TableColumn<Row>, event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (props.fixedWidths || event.button !== 0) return;
    const pixels = resizeStartWidth(event.currentTarget);
    if (!pixels) return;
    event.preventDefault();
    event.stopPropagation();
    stopResize?.(true);
    const initial = layout();
    const budget = contentBudget();
    const available = viewport.clientWidth - selectionWidth();
    const initialKey = props.tableKey;
    const initialCallback = props.onLayout;
    const applyLayout = (next: TableLayout) => {
      if (initialCallback) initialCallback(next, initialKey);
      else setLocalLayout(next);
    };
    const pointerId = event.pointerId;
    const start = event.clientX;
    let delta = 0;
    let frame = 0;
    const resized = () => resizeColumn(column, initial, pixels, delta, budget, available);
    const preview = () => {
      frame = 0;
      setResizePreview(resized());
    };
    const movePointer = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      next.preventDefault();
      delta = next.clientX - start;
      if (!frame) frame = requestAnimationFrame(preview);
    };
    const endPointer = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      delta = next.clientX - start;
      stopResize?.(false);
    };
    const cancelPointer = (next: PointerEvent) => {
      if (next.pointerId === pointerId) stopResize?.(true);
    };
    const cancel = () => stopResize?.(true);
    stopResize = (cancelled) => {
      window.removeEventListener("pointermove", movePointer);
      window.removeEventListener("pointerup", endPointer);
      window.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("blur", cancel);
      if (frame) cancelAnimationFrame(frame);
      if (!cancelled && delta !== 0) applyLayout(resized());
      setResizePreview(undefined);
      suppressSortUntil = performance.now() + 150;
      setResizing(null);
      stopResize = undefined;
    };
    setResizing(column.id);
    window.addEventListener("pointermove", movePointer, { passive: false });
    window.addEventListener("pointerup", endPointer);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("blur", cancel);
  };
  createEffect(
    on(
      () => props.tableKey,
      () => {
        stopResize?.(true);
      }
    )
  );
  onCleanup(() => stopResize?.(true));
  const selectionRows = () => props.selectionRows ?? props.rows;
  const selectedCount = createMemo(() => {
    const selected = props.selection;
    const rowId = props.rowId;
    return selectionRows().reduce((count, row) => count + Number(selected?.has(rowId(row)) === true), 0);
  });
  const allSelected = () => selectionRows().length > 0 && selectedCount() === selectionRows().length;
  createEffect(() => {
    if (selectAll) selectAll.indeterminate = !allSelected() && selectedCount() > 0;
  });
  const sortedRows = createMemo(() =>
    props.onSort ? props.rows : sortTableRows(props.rows, props.columns, sort(), props.language)
  );
  const toggleOne = (row: Row, checked: boolean) => {
    const selected = new Set(props.selection);
    if (checked) selected.add(props.rowId(row));
    else selected.delete(props.rowId(row));
    props.onSelection?.(selected);
  };
  const toggleAll = (checked: boolean) => {
    const selected = new Set(props.selection);
    for (const row of selectionRows()) {
      if (checked) selected.add(props.rowId(row));
      else selected.delete(props.rowId(row));
    }
    props.onSelection?.(selected);
  };
  return (
    <div
      ref={(element) => {
        viewport = element;
        props.scrollRef?.(element);
      }}
      class="table-scroll"
      onScroll={captureScroll}
    >
      <table
        ref={table}
        class="data-table"
        aria-label={props.label}
        data-density={layout().density}
        data-fixed-widths={props.fixedWidths || undefined}
        data-content-sized={contentBudget() ? true : undefined}
        data-header-sized={props.fitColumnHeaders || undefined}
        data-resized={customized() || undefined}
        style={
          tableWidth()
            ? { width: tableWidth() }
            : reportDrawerSize && !props.fixedWidths && !props.fitColumnHeaders
              ? { "min-width": `${drawerTableWidth() ?? 0}px` }
              : props.fitColumnHeaders
                ? {
                    "table-layout": "auto",
                    ...(reportDrawerSize ? { "min-width": `${drawerTableWidth() ?? 0}px` } : {}),
                    width:
                      props.fixedWidths && visibleColumns().every((column) => column.width !== undefined)
                        ? "max-content"
                        : "100%"
                  }
                : props.fixedWidths
                  ? {
                      "min-width": fixedWidth(),
                      width: visibleColumns().every((column) => column.width !== undefined)
                        ? fixedWidth()
                        : "100%"
                    }
                  : undefined
        }
      >
        <colgroup>
          <Show when={props.selection !== undefined}>
            <col class="selection-column" />
          </Show>
          <For each={visibleColumns()}>
            {(column) => (
              <col
                style={{
                  width: columnWidth(column)
                }}
              />
            )}
          </For>
        </colgroup>
        <thead>
          <tr>
            <Show when={props.selection !== undefined}>
              <th class="selection-cell" scope="col">
                <TableSelectionCheckbox
                  inputRef={(element) => {
                    selectAll = element;
                  }}
                  label={props.text(props.selectionRows ? "selectAllFiltered" : "selectAll")}
                  checked={allSelected()}
                  disabled={!selectionRows().length}
                  onChange={toggleAll}
                />
              </th>
            </Show>
            <For each={visibleColumns()}>
              {(column) => (
                <th
                  scope="col"
                  data-column-id={column.id}
                  data-compact-column={Boolean(column.compactWidth) || undefined}
                  style={
                    props.fitColumnHeaders && (column.minWidth ?? column.width)
                      ? { "min-width": `${column.minWidth ?? column.width}px` }
                      : undefined
                  }
                  classList={{
                    "is-resizing": resizing() === column.id
                  }}
                  aria-sort={
                    sort()?.id === column.id ? (sort()?.direction === 1 ? "ascending" : "descending") : "none"
                  }
                >
                  <button
                    type="button"
                    class="column-label"
                    title={
                      column.sortable === false
                        ? column.label
                        : `${column.label} · ${props.text("columnHelp")}`
                    }
                    draggable={false}
                    onClick={() => {
                      if (column.sortable === false || performance.now() < suppressSortUntil || resizing())
                        return;
                      const previous = sort();
                      const next = {
                        id: column.id,
                        direction:
                          previous?.id === column.id
                            ? previous.direction === 1
                              ? -1
                              : 1
                            : (column.initialSortDirection ?? 1)
                      } as const;
                      if (props.onSort) {
                        props.onSort(next);
                        return;
                      }
                      updateLayout({
                        ...layout(),
                        sort: next
                      });
                    }}
                  >
                    <span>{column.label}</span>
                    <Show when={sort()?.id === column.id}>
                      <span class="sort-direction" aria-hidden="true">
                        <Icon name={sort()?.direction === 1 ? "up" : "down"} />
                      </span>
                    </Show>
                  </button>
                  <Show when={!props.fixedWidths && !column.compactWidth}>
                    <span
                      class="column-resize"
                      role="separator"
                      aria-orientation="vertical"
                      aria-valuemin={contentBudget() ? 28 : (column.minWidth ?? 28)}
                      aria-valuemax={4096}
                      aria-valuenow={savedWidth(column, layout()) ?? column.preferredWidth}
                      onFocus={(event) => {
                        const width = event.currentTarget.closest("th")?.getBoundingClientRect().width;
                        if (width)
                          event.currentTarget.setAttribute("aria-valuenow", String(Math.round(width)));
                      }}
                      aria-label={`${props.text("resizeColumn")}: ${column.label}`}
                      title={props.text("resizeColumn")}
                      tabIndex={0}
                      onPointerDown={(event) => startResize(column, event)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                        event.preventDefault();
                        const pixels = resizeStartWidth(event.currentTarget);
                        if (!pixels) return;
                        const delta = (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 24 : 8);
                        updateLayout(
                          resizeColumn(
                            column,
                            layout(),
                            pixels,
                            delta,
                            contentBudget(),
                            viewport.clientWidth - selectionWidth()
                          )
                        );
                      }}
                    />
                  </Show>
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={sortedRows()}>
            {(row) => {
              const highlight = createMemo(() => props.rowHighlight?.(row));
              return (
                <tr
                  classList={{
                    "is-selected": props.selection?.has(props.rowId(row)),
                    "is-highlighted": !!highlight()
                  }}
                  style={{ "--row-highlight": highlight()?.background }}
                  aria-description={highlight()?.description}
                  data-row-id={props.rowId(row)}
                  draggable={!!props.onDragStart}
                  tabIndex={props.onContextMenu || props.onRowActivate ? 0 : undefined}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
                    props.onRowActivate?.(row);
                  }}
                  onDragStart={(event) => props.onDragStart?.(row, event)}
                  onContextMenu={(event) => {
                    if (
                      (event.target as HTMLElement).closest(
                        "input, textarea, [contenteditable]:not([contenteditable=false])"
                      )
                    )
                      return;
                    if (!props.onContextMenu) return;
                    event.preventDefault();
                    props.onContextMenu(row, { x: event.clientX, y: event.clientY });
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.target === event.currentTarget &&
                      (event.key === "Enter" || event.key === " ") &&
                      props.onRowActivate
                    ) {
                      event.preventDefault();
                      props.onRowActivate(row);
                      return;
                    }
                    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
                    if (
                      (event.target as HTMLElement).closest(
                        "input, textarea, [contenteditable]:not([contenteditable=false])"
                      )
                    )
                      return;
                    if (!props.onContextMenu) return;
                    event.preventDefault();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    props.onContextMenu(row, { x: bounds.left + 12, y: bounds.top + bounds.height });
                  }}
                >
                  <Show when={props.selection !== undefined}>
                    <td class="selection-cell">
                      <TableSelectionCheckbox
                        label={`${props.text("selectRow")}: ${props.columns.find((column) => column.id === "name")?.value(row) ?? props.rowId(row)}`}
                        checked={props.selection?.has(props.rowId(row)) ?? false}
                        onChange={(checked) => toggleOne(row, checked)}
                      />
                    </td>
                  </Show>
                  <For each={visibleColumns()}>
                    {(column) => {
                      const display = createMemo(() => {
                        const title = column.title?.(row);
                        const value = title == null || !column.content ? column.value(row) : undefined;
                        return { title, value };
                      });
                      return (
                        <td
                          data-column-id={column.id}
                          data-compact-column={Boolean(column.compactWidth) || undefined}
                          data-flexible-column={
                            (column.width === undefined && !column.compactWidth) || undefined
                          }
                          title={
                            display().title ??
                            [String(display().value), highlight()?.description].filter(Boolean).join(" · ")
                          }
                        >
                          <div class="cell-value">
                            {column.content ? column.content(row) : display().value}
                          </div>
                        </td>
                      );
                    }}
                  </For>
                </tr>
              );
            }}
          </For>
          <Show when={props.rows.length === 0}>
            <tr>
              <td
                class="table-empty"
                colSpan={visibleColumns().length + (props.selection === undefined ? 0 : 1)}
              >
                {props.emptyText ?? props.text("empty")}
              </td>
            </tr>
          </Show>
        </tbody>
        <Show when={props.summary}>
          <tfoot>
            <tr>
              <Show when={props.selection !== undefined}>
                <td class="selection-cell" />
              </Show>
              <For each={summaryCells()}>
                {(cell) => (
                  <td
                    data-column-id={cell.id}
                    data-flexible-column={
                      visibleColumns().find((column) => column.id === cell.id)?.width === undefined ||
                      undefined
                    }
                    title={cell.text}
                    colSpan={cell.span}
                    classList={{ "table-summary-label": cell.label }}
                  >
                    <div class="cell-value">
                      {visibleColumns()
                        .find((column) => column.id === cell.id)
                        ?.summaryContent?.(cell.text) ?? cell.text}
                    </div>
                  </td>
                )}
              </For>
            </tr>
          </tfoot>
        </Show>
      </table>
    </div>
  );
}
