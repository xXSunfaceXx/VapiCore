import { listColumnSizes } from "../lists/column-sizes";
import type { StorageChoice } from "../storage/StorageOptions";
import { ManufacturerFilter, StorageFilter } from "../lists/Filters.tsx";
import { matchesShoppingFilters, shoppingSearchText } from "./filters";
import type { ShoppingStockFilter } from "../../../shared/application/list-state-contract";
import { For } from "solid-js";
import { TablePagination } from "../../components/TablePagination";
import { formatDecimal } from "../../format-number";
import { exchangeText } from "../exchange/text";
import { functionColors } from "../../../shared/application/function-colors-contract";
import { colorText } from "../colors/text";
import { createListState, type ListSession } from "../lists/state";
import { intakeMenu } from "./intake-menu";
import { createEffect, createMemo, createSignal, Show } from "solid-js";
import type { ShoppingSummary } from "../../../shared/application/list-actions-contract";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import type { LabelKey } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TableDensityControls } from "../../components/TableLayoutControls";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { emptyTableLayout, type TableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { listActionMenu, type ListActionHandler } from "../list-actions/menu";
import { retainSelection } from "../list-actions/selection";
import { errorText, type WorkflowText } from "../text";
import type { ShoppingStore } from "./store";
export function ShoppingPage(props: {
  session?: ListSession;
  store: ShoppingStore;
  preferences: WorkspacePreferences;
  onPreferences: (value: WorkspacePreferences) => void;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  blocked: boolean;
  onListAction: ListActionHandler;
  onIntake?: (ids: string[]) => void;
  onEdit?: (id: string) => void;
  onOpenShop?: (id: string, revision: number) => void;
  packageManagementEnabled?: boolean;
  onCatalog?: () => void;
  storage?: readonly StorageChoice[];
  onMissingFlavors?: () => void;
  onCatalogDragOver?: (event: DragEvent) => void;
  onCatalogDrop?: (event: DragEvent) => void;
}) {
  const state = createListState(() => "shopping", props);
  const { page, setPage, selected, setSelected } = state;
  const search = () => state.filters().query;
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const layout = () => props.preferences.shoppingLayout ?? emptyTableLayout();
  const size = () => props.preferences.shoppingPageSize ?? 50;
  const updateLayout = (next: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      shoppingLayout: { ...next, order: [...next.order], hidden: [] }
    });
  const columns = createMemo<TableColumn<ShoppingSummary>[]>(() => [
    {
      id: "manufacturer",
      label: props.workflow("labels.stashColumns.manufacturer"),
      weight: 20,
      ...listColumnSizes.manufacturer,
      value: (row) => row.manufacturer
    },
    {
      id: "name",
      label: props.workflow("labels.stashColumns.name"),
      weight: 60,
      ...listColumnSizes.name,
      value: (row) => row.name,
      content: (row) => (
        <button
          type="button"
          class="cell-link"
          disabled={props.blocked || !props.onEdit}
          onClick={() => props.onEdit?.(row.id)}
        >
          {row.name}
        </button>
      )
    },
    {
      id: "stock",
      label: props.workflow("labels.stashColumns.stock"),
      weight: 20,
      ...listColumnSizes.stock,
      value: (row) =>
        row.stock_ml === null ? "—" : formatDecimal(row.stock_ml, props.preferences.language) + " ml",
      sortValue: (row) => row.stock_ml ?? -1
    },
    {
      id: "price",
      label: props.workflow("labels.stashColumns.price"),
      weight: 20,
      ...listColumnSizes.price,
      fitWidth: 60,
      value: (row) =>
        row.cost_per_ml == null ? "—" : formatDecimal(row.cost_per_ml, props.preferences.language, 6) + "/ml",
      sortValue: (row) => row.cost_per_ml ?? -1
    }
  ]);
  const manufacturers = createMemo(() => {
    const compare = new Intl.Collator(props.preferences.language, { numeric: true }).compare;
    return [
      ...new Set(
        props.store
          .rows()
          .map((row) => row.manufacturer.trim())
          .filter(Boolean)
      )
    ].sort(compare);
  });
  const searchTexts = createMemo(() => {
    const containers = new Map((props.storage ?? []).map((container) => [container.id, container]));
    return new Map(props.store.rows().map((row) => [row.id, shoppingSearchText(row, containers)]));
  });
  const sorted = createMemo(() =>
    sortTableRows(
      props.store
        .rows()
        .filter((row) => matchesShoppingFilters(row, state.filters(), searchTexts().get(row.id) ?? "")),
      columns(),
      layout().sort,
      props.preferences.language
    )
  );
  const pages = () => Math.max(1, Math.ceil(sorted().length / size()));
  const current = () => Math.min(page(), pages() - 1);
  createEffect(() => {
    const rows = props.store.rows();
    if (props.store.loaded()) setSelected((previous) => retainSelection(rows, previous));
  });
  createEffect(() => {
    if (props.store.loaded()) setPage(current());
  });
  return (
    <section
      class="list-page"
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
      aria-label={props.text("shopping")}
      onDragOver={(event) => props.onCatalogDragOver?.(event)}
      onDrop={(event) => props.onCatalogDrop?.(event)}
    >
      <header class="list-toolbar">
        <label class="search-field">
          <Icon name="search" />
          <input
            type="search"
            maxLength={500}
            aria-label={props.text("search")}
            placeholder={props.text("search")}
            value={search()}
            onInput={(event) => {
              state.update({ query: event.currentTarget.value });
              setPage(0);
            }}
          />
        </label>
        <ManufacturerFilter
          value={state.filters().manufacturer ?? ""}
          onChange={(manufacturer) => state.update({ manufacturer })}
          manufacturers={manufacturers()}
          text={props.workflow}
        />
        <select
          aria-label={props.workflow("labels.stashColumns.stock")}
          value={state.filters().stock ?? ""}
          onChange={(event) => state.update({ stock: event.currentTarget.value as ShoppingStockFilter })}
        >
          <option value="">{props.workflow("ui.filter.stockAll")}</option>
          <For each={["empty", "low", "available"] as const}>
            {(value) => (
              <option value={value}>
                {props.workflow(
                  value === "empty"
                    ? "ui.filter.stockEmpty"
                    : value === "low"
                      ? "ui.filter.stockLow"
                      : "ui.filter.stockAvailable"
                )}
              </option>
            )}
          </For>
        </select>
        <StorageFilter
          value={state.filters().storage ?? ""}
          onChange={(storage) => state.update({ storage })}
          containers={props.storage ?? []}
          text={props.workflow}
        />
        <div class="table-actions">
          <TableDensityControls
            layout={layout()}
            onLayout={updateLayout}
            defaultDensity={props.preferences.density}
            text={props.text}
          />
          <Show when={props.onMissingFlavors}>
            <button
              type="button"
              class="icon-button"
              data-shopping-missing-open
              aria-label={props.workflow("ui.shopping.scanMissingFromRecipes")}
              title={props.workflow("ui.shopping.scanMissingFromRecipes")}
              disabled={props.blocked}
              onClick={() => props.onMissingFlavors?.()}
            >
              <Icon name="search" />
            </button>
          </Show>
          <Show when={props.onCatalog}>
            <button
              type="button"
              class="icon-button"
              aria-label={props.workflow("ui.shopping.addDialogTitle")}
              title={props.workflow("ui.shopping.addDialogTitle")}
              disabled={props.blocked}
              onClick={() => props.onCatalog?.()}
            >
              <Icon name="add" />
            </button>
          </Show>
        </div>
      </header>
      <Show when={props.store.error()}>
        <StatusMessage
          source="shopping-error"
          level="error"
          actions={[
            {
              id: "retry",
              label: props.workflow("refresh"),
              disabled: props.blocked,
              run: () => void props.store.load()
            }
          ]}
        >
          {errorText(props.store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage active source="shopping-loading" level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <DataTable
        rowHighlight={(row) =>
          functionColors(props.preferences).shoppingOwnedHighlightEnabled && row.owned
            ? {
                background: "var(--shopping-owned)",
                description: colorText(props.preferences.language)("ui.shopping.owned")
              }
            : undefined
        }
        scrollState={state.scroll()}
        scrollReady={props.store.loaded()}
        label={props.text("shopping")}
        tableKey="shopping"
        rows={sorted().slice(current() * size(), (current() + 1) * size())}
        columns={columns()}
        rowId={(row) => row.id}
        language={props.preferences.language}
        text={props.text}
        layout={{ ...layout(), hidden: [], density: layout().density ?? props.preferences.density }}
        onLayout={updateLayout}
        selection={selected()}
        selectionRows={sorted()}
        onSelection={setSelected}
        onContextMenu={(row, point) =>
          setMenu({
            ...point,
            actions: [
              ...(props.onEdit && !props.blocked && !props.store.busy()
                ? [
                    {
                      icon: "edit" as const,
                      label: props.workflow("ui.actions.edit"),
                      run: () => props.onEdit?.(row.id)
                    }
                  ]
                : []),
              ...(row.has_shop_url && props.onOpenShop && !props.blocked && !props.store.busy()
                ? [
                    {
                      label: exchangeText(props.preferences.language)("ui.shopping.openShopUrl"),
                      icon: "shopping" as const,
                      run: () => props.onOpenShop?.(row.id, row.row_revision)
                    }
                  ]
                : []),
              ...intakeMenu({
                rows: props.store.rows(),
                selected: selected(),
                targetId: row.id,
                blocked: props.blocked,
                packageManagementEnabled: props.packageManagementEnabled ?? false,
                text: props.workflow,
                run: props.onIntake
              }),
              ...listActionMenu({
                group: "shopping",
                rows: props.store.rows(),
                selected: selected(),
                targetId: row.id,
                blocked: props.blocked,
                text: props.workflow,
                run: props.onListAction,
                clearSelection: () => setSelected(new Set())
              })
            ]
          })
        }
      />
      <TablePagination
        total={sorted().length}
        page={current()}
        pageSize={size()}
        onPage={setPage}
        text={props.text}
        onPageSize={(size) => {
          state.resetScroll();
          props.onPreferences({ ...props.preferences, shoppingPageSize: size });
          setPage(0);
        }}
      />
      <Show when={menu()}>
        {(entry) => <ContextMenu {...entry()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
    </section>
  );
}
