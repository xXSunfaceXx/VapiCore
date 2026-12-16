import { createMemo, createSignal, For, Show } from "solid-js";
import type { AromaMapNode, AromaTableRequest } from "../../../shared/application/aroma-map-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TablePagination } from "../../components/TablePagination";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import { Icon } from "../../components/Icon";
import { emptyTableLayout } from "../../table-layout";
import { messages, type Language } from "../../labels";
import { nodeAppearance } from "./appearance";
import type { AromaMapStore } from "./store";
import type { AromaMapText } from "./text";

export function AromaTable(props: {
  store: AromaMapStore;
  text: AromaMapText;
  language: Language;
  disabled: boolean;
  mount: () => HTMLElement;
  onPick: (ids: string[]) => void;
}) {
  const data = () => props.store.readyTable();
  const centers = () => data()?.focusNodes ?? (data()?.focus ? [data()!.focus!] : []);
  const focused = () => !!data()?.selection.combinationIds.length || !!data()?.focus;
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const effectiveLayout = createMemo(() => ({
    ...layout(),
    sort: {
      id: props.store.tableQuery().sort,
      direction: props.store.tableQuery().direction === "asc" ? (1 as const) : (-1 as const)
    }
  }));
  const columns = createMemo<TableColumn<AromaMapNode>[]>(() => [
    {
      id: "name",
      label: props.text("flavor"),
      weight: 4,
      value: (row) => row.name,
      content: (row) => {
        const appearance = () =>
          nodeAppearance(row, focused() ? row.recipes : (row.connections ?? 0), data()?.referenceMax ?? 1);
        return (
          <span class="aroma-analysis-name">
            <img
              src={appearance().image}
              alt=""
              aria-hidden="true"
              data-aroma-row-icon={row.id}
              data-aroma-score={focused() ? row.recipes : (row.connections ?? 0)}
            />
            <span>{row.name}</span>
          </span>
        );
      }
    },
    { id: "manufacturer", label: props.text("manufacturer"), weight: 2, value: (row) => row.manufacturer },
    {
      id: "recipes",
      label: props.text(focused() ? "sharedRecipes" : "recipes"),
      weight: 1.5,
      value: (row) => row.recipes,
      initialSortDirection: -1
    },
    ...(!focused()
      ? [
          {
            id: "connections",
            label: props.text("partners"),
            weight: 1.5,
            value: (row: AromaMapNode) => row.connections ?? 0,
            initialSortDirection: -1 as const
          }
        ]
      : []),
    {
      id: "details",
      label: "",
      weight: 0,
      compactWidth: 44,
      sortable: false,
      value: () => "",
      content: (row) => (
        <button
          type="button"
          class="icon-button"
          data-aroma-row-details={row.id}
          title={props.text("details")}
          aria-label={props.text("details") + ": " + row.name}
          disabled={props.disabled || props.store.loading()}
          onClick={(event) => {
            event.stopPropagation();
            const center = data()?.focus?.id;
            props.onPick(center ? [center, row.id] : [row.id]);
          }}
        >
          <Icon name="info" context />
        </button>
      )
    }
  ]);
  return (
    <section
      class="aroma-analysis-table"
      data-aroma-table
      aria-label={props.text("tableView")}
      aria-busy={props.store.loading()}
    >
      <div class="aroma-analysis-toolbar">
        <Show when={centers().length}>
          <div class="aroma-analysis-focus-group" aria-label={props.text("combinationSelected")}>
            <For each={centers()}>
              {(focus) => (
                <button
                  type="button"
                  class="aroma-analysis-focus"
                  data-aroma-focus
                  data-aroma-focus-id={focus.id}
                  disabled={props.disabled || props.store.loading()}
                  onClick={() => props.onPick([focus.id])}
                >
                  {focus.manufacturer ? focus.manufacturer + " · " : ""}
                  {focus.name}
                </button>
              )}
            </For>
          </div>
        </Show>
        <TableLayoutControls
          tableKey="aroma-analysis"
          columns={columns()}
          layout={effectiveLayout()}
          onLayout={setLayout}
          text={(key) => messages[props.language][key]}
          mount={props.mount}
          defaultDensity="medium"
        />
      </div>
      <div class="aroma-analysis-scroll" inert={props.disabled || props.store.loading()}>
        <DataTable
          label={props.text("tableView")}
          rows={data()?.rows ?? []}
          columns={columns()}
          rowId={(row) => row.id}
          language={props.language}
          text={(key) => messages[props.language][key]}
          layout={effectiveLayout()}
          onLayout={setLayout}
          onSort={(sort) =>
            props.store.changeTable({
              sort: sort.id as AromaTableRequest["sort"],
              direction: sort.direction === 1 ? "asc" : "desc"
            })
          }
          onRowActivate={(row) => {
            if (!props.disabled && !props.store.loading()) props.onPick([row.id]);
          }}
          emptyText={props.text(
            props.store.loading()
              ? "loading"
              : data()?.selection.combinationIds.length && data()?.totalRecipes === 0
                ? "combinationEmpty"
                : "empty"
          )}
        />
      </div>
      <div data-aroma-table-pagination>
        <TablePagination
          total={data()?.totalRows ?? 0}
          page={(data()?.page ?? props.store.tableQuery().page) - 1}
          pageSize={data()?.pageSize ?? props.store.tableQuery().pageSize}
          onPage={(page) => props.store.changeTable({ page: page + 1 })}
          disabled={props.disabled || props.store.loading()}
          text={(key) => messages[props.language][key]}
        />
      </div>
    </section>
  );
}
