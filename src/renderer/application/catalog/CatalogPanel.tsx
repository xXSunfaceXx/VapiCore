import { createScrollLoader } from "../../components/createScrollLoader";
import { createMemo, createSignal, createEffect, on, onMount, onCleanup, Show } from "solid-js";
import {
  catalogEntryId,
  type CatalogEntry,
  type CatalogQuery
} from "../../../shared/application/catalog-contract";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import type { LabelKey } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import { Icon } from "../../components/Icon";
import { emptyTableLayout, type TableLayout } from "../../table-layout";
import type { WorkflowText } from "../text";
import type { CatalogStore } from "./store";
import { ManufacturerFilter } from "../lists/Filters.tsx";
import { CatalogStatus } from "./CatalogStatus";
import { colorText } from "../colors/text";
import { functionColors } from "../../../shared/application/function-colors-contract";
export function CatalogPanel(props: {
  store: CatalogStore;
  preferences: WorkspacePreferences;
  onPreferences: (next: WorkspacePreferences) => void;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onBusy: (value: boolean) => void;
}) {
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const layout = () => props.preferences.catalogLayout ?? emptyTableLayout();
  const numberFormat = createMemo(
    () => new Intl.NumberFormat(props.preferences.language, { maximumFractionDigits: 3 })
  );
  const updateLayout = (value: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      catalogLayout: { ...value, order: [...value.order], hidden: [...value.hidden] }
    });
  const columns = createMemo<TableColumn<CatalogEntry>[]>(() => [
    {
      id: "manufacturer",
      label: props.workflow("labels.stashColumns.manufacturer"),
      weight: 22,
      value: (row) => row.manufacturer
    },
    { id: "name", label: props.workflow("labels.stashColumns.name"), weight: 58, value: (row) => row.name },
    {
      id: "stock",
      label: props.workflow("labels.stashColumns.stock"),
      weight: 20,
      value: (row) => (row.stockMl === null ? "—" : numberFormat().format(row.stockMl) + " ml"),
      sortValue: (row) => row.stockMl ?? -1
    }
  ]);
  const sort = (): CatalogQuery["sort"] => {
    const current = layout().sort;
    return current && ["name", "manufacturer", "stock"].includes(current.id)
      ? { id: current.id as "name" | "manufacturer" | "stock", direction: current.direction }
      : null;
  };
  createEffect(
    on(
      () => JSON.stringify({ language: props.preferences.language, sort: sort() }),
      () =>
        props.store.configure({
          language: props.preferences.language,
          sort: sort(),
          limit: 50,
          offset: 0
        })
    )
  );
  createEffect(() => props.onBusy(props.store.blocked()));
  onMount(() => props.store.activate());
  onCleanup(() => {
    props.store.deactivate();
    props.onBusy(false);
  });
  createEffect(
    on(
      () => [props.store.query(), props.store.data()],
      () => setMenu(null)
    )
  );
  const scrollRef = createScrollLoader({
    ready: () => props.store.canLoadMore(),
    version: () => props.store.data(),
    reset: () => JSON.stringify(props.store.query()),
    load: () => void props.store.loadMore()
  });
  return (
    <section class="catalog-panel" onDragEnd={() => props.store.endDrag()}>
      <header class="catalog-toolbar">
        <select
          class="catalog-source"
          aria-label={props.workflow("ui.shopping.addSourceFilterAria")}
          value={props.store.query().source ?? "atf"}
          disabled={props.store.blocked()}
          onChange={(event) =>
            props.store.configure({ source: event.currentTarget.value as "atf" | "stash" }, 0)
          }
        >
          <option value="atf">{props.workflow("ui.shopping.fromAtf")}</option>
          <option value="stash">{props.workflow("ui.shopping.fromStash")}</option>
        </select>
        <ManufacturerFilter
          label={props.workflow("ui.shopping.addManufacturerFilterAria")}
          allLabel={props.workflow("catalogAllManufacturers")}
          value={props.store.query().manufacturer ?? ""}
          manufacturers={props.store.data()?.manufacturers ?? []}
          text={props.workflow}
          disabled={props.store.blocked()}
          onChange={(value) => props.store.configure({ manufacturer: value || null, offset: 0 }, 0)}
        />
        <label class="search-field">
          <Icon name="search" />
          <input
            type="search"
            maxLength={200}
            aria-label={props.workflow("ui.shopping.addSearchPlaceholder")}
            placeholder={props.workflow("ui.shopping.addSearchPlaceholder")}
            value={props.store.query().query}
            disabled={props.store.blocked()}
            onInput={(event) => props.store.configure({ query: event.currentTarget.value, offset: 0 })}
          />
        </label>
        <div class="table-actions">
          <TableLayoutControls
            tableKey="catalog"
            columns={columns()}
            layout={layout()}
            onLayout={updateLayout}
            defaultDensity={props.preferences.density}
            text={props.text}
            mount={props.mount}
          />
        </div>
      </header>
      <DataTable
        scrollRef={scrollRef}
        label={props.text("catalogue")}
        tableKey="catalog"
        rows={props.store.data()?.rows ?? []}
        columns={columns()}
        rowId={catalogEntryId}
        rowHighlight={(row) =>
          functionColors(props.preferences).shoppingOwnedHighlightEnabled && row.owned
            ? {
                background: "var(--shopping-owned)",
                description: colorText(props.preferences.language)("ui.shopping.owned")
              }
            : undefined
        }
        language={props.preferences.language}
        text={props.text}
        layout={{ ...layout(), density: layout().density ?? props.preferences.density }}
        onLayout={updateLayout}
        onRowActivate={(row) => void props.store.add(row)}
        onDragStart={(row, event) => props.store.startDrag(row, event)}
        onContextMenu={(row, point) => {
          if (!props.store.blocked() && !props.store.loading() && !props.store.readError())
            setMenu({
              ...point,
              actions: [{ label: props.text("add"), icon: "add", run: () => void props.store.add(row) }]
            });
        }}
      />
      <Show when={menu()}>
        {(entry) => <ContextMenu {...entry()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <CatalogStatus language={props.preferences.language} store={props.store} text={props.workflow} />
    </section>
  );
}
