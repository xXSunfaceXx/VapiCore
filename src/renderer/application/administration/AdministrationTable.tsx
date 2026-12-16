import { createSignal, createMemo, createEffect, on, type JSX } from "solid-js";
import { createScrollLoader } from "../../components/createScrollLoader";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TableColumnsMenu } from "../../components/TableColumnsMenu";
import { emptyTableLayout, type TableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import type { Language, LabelKey } from "../../labels";
export function AdministrationTable<Row>(props: {
  rows: readonly Row[];
  columns: TableColumn<Row>[];
  rowId: (row: Row) => string;
  label: string;
  language: Language;
  text: (key: LabelKey) => string;
  mount: () => HTMLElement;
  onContextMenu?: (row: Row, point: { x: number; y: number }) => void;
  toolbar?: JSX.Element;
  hint?: string;
  leadingRows?: readonly Row[];
  requiredColumns?: readonly string[];
  rowGroup?: (row: Row) => number;
  filterKey?: string;
}) {
  const [query, setQuery] = createSignal("");
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const [limit, setLimit] = createSignal(50);
  let viewport: HTMLDivElement | undefined;
  const displayedLayout = createMemo(() => ({
    ...layout(),
    hidden: layout().hidden.filter((id) => !props.requiredColumns?.includes(id))
  }));
  const changeLayout = (next: TableLayout) =>
    setLayout((previous) => ({
      ...next,
      hidden: [
        ...new Set([...next.hidden, ...previous.hidden.filter((id) => props.requiredColumns?.includes(id))])
      ]
    }));
  createEffect(
    on(
      () => props.leadingRows?.map(props.rowId).join("\n"),
      () => {
        if (props.leadingRows?.length && viewport) viewport.scrollTop = 0;
      }
    )
  );
  const rows = createMemo(() => {
    const sorted = sortTableRows(
      props.rows.filter((row) =>
        props.columns.some((column) =>
          String(column.value(row))
            .toLocaleLowerCase(props.language)
            .includes(query().trim().toLocaleLowerCase(props.language))
        )
      ),
      props.columns,
      layout().sort,
      props.language
    );
    const group = props.rowGroup;
    return group ? [...sorted].sort((left, right) => group(left) - group(right)) : sorted;
  });
  const reset = () => JSON.stringify([query(), layout().sort, props.language, props.filterKey]);
  createEffect(on(reset, () => setLimit(50)));
  const scrollRef = createScrollLoader({
    ready: () => limit() < rows().length,
    version: () => [rows(), limit()],
    reset,
    load: () => setLimit((previous) => Math.min(rows().length, previous + 50))
  });
  return (
    <>
      <div class="administration-toolbar">
        <input
          type="search"
          aria-label={props.text("search")}
          placeholder={props.text("search")}
          value={query()}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
          }}
        />
        <TableColumnsMenu
          tableKey={props.label}
          columns={props.columns}
          layout={displayedLayout()}
          onLayout={changeLayout}
          text={props.text}
          mount={props.mount}
        />
        {props.toolbar}
      </div>
      {props.hint && <p class="field-hint administration-hint">{props.hint}</p>}
      <DataTable
        scrollRef={(element) => {
          viewport = element;
          scrollRef(element);
        }}
        rows={[...(props.leadingRows ?? []), ...rows().slice(0, limit())]}
        columns={props.columns}
        rowId={props.rowId}
        label={props.label}
        language={props.language}
        text={props.text}
        layout={displayedLayout()}
        onSort={(sort) => setLayout((previous) => ({ ...previous, sort }))}
        onLayout={changeLayout}
        onContextMenu={props.onContextMenu}
      />
    </>
  );
}
