import type { LabelEntry } from "../labels/entry";
import { batchColumn, batchSearch, labelMenu } from "../labels/batches";
import { aromaColumnSize, listColumnSizes, maxCategoryCount } from "../lists/column-sizes";
import { StorageBadge } from "../../components/StorageBadge";
import { describeStorage } from "../storage/presentation";
import { TablePagination } from "../../components/TablePagination";
import { formatDecimal } from "../../format-number";
import { createTableExport, ExchangeActions, type CopyEntryQr } from "../exchange/ExchangeActions";
import type { ExchangeTarget } from "../exchange/ExchangePanel";
import { useCategoryIcon } from "../../components/CategoryImages";
import { functionColors } from "../../../shared/application/function-colors-contract";
import { isStockAlarmReached } from "../../../shared/application/row-signals";
import { typeColorStyle } from "../colors/presentation";
import { colorText } from "../colors/text";
import { createListState, type ListSession } from "../lists/state";
import { CategoryFilter, ManufacturerFilter, RatingFilter, StorageFilter } from "../lists/Filters.tsx";
import {
  categorySearchText,
  matchesCategory,
  selectedCategories,
  matchesRating,
  matchesStorage,
  matchesSearch
} from "../lists/filters";
import { packageMenu, type PackageHandler } from "../packages/menu";
import { aromaMapText } from "../aroma-map/text";
import { atfUsageText } from "../atf-usage/text";
import { createEffect } from "solid-js";
import { retainSelection } from "../list-actions/selection";
import { listActionMenu, type ListActionHandler } from "../list-actions/menu";
import { metadataMenuActions } from "../metadata/menu";
import type { MetadataAction, MetadataSelection } from "../../../shared/application/metadata-contract";
import type { CalculatorDefaults } from "../../../shared/application/calculator-state-contract";
import { StatusMessage } from "../../status/Status";
import { For, Show, createMemo, createSignal } from "solid-js";
import type { IngredientRow } from "../../../shared/types";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import { resolveStorageLocations } from "../../../shared/storage-location";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import { Icon } from "../../components/Icon";
import { StarRating } from "../../components/StarRating";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import type { LabelKey } from "../../labels";
import { type TableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { atfUsage, isStashedIngredient, newIngredient } from "./model";
import type { IngredientStore } from "./store";
import { errorText, type WorkflowText } from "../text";

export function IngredientsPage(props: {
  session?: ListSession;
  store: IngredientStore;
  defaults?: CalculatorDefaults;
  preferences: WorkspacePreferences;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onPreferences: (preferences: WorkspacePreferences) => void;
  onOpen: (row: IngredientRow, editing: boolean) => void;
  onAtfUsage?: (id: string) => void;
  onAromaMap?: (id: string) => void;
  onOpenLink?: (id: string, revision: number) => void;
  mount: () => HTMLElement;
  onMetadata: (selection: MetadataSelection, action: MetadataAction) => void;
  onListAction?: ListActionHandler;
  onPackages?: PackageHandler;
  onExchange?: (target: ExchangeTarget) => void;
  onCopyQr?: CopyEntryQr;
  onLabel?: (entry: LabelEntry) => void;
  blocked: boolean;
}) {
  const iconSource = useCategoryIcon();
  const stashed = createMemo(() => props.store.rows().filter(isStashedIngredient));
  const storageContainers = createMemo(
    () => new Map((props.store.context()?.storage ?? []).map((container) => [container.id, container]))
  );
  const storageDescriptions = createMemo(() => {
    const containers = storageContainers();
    return new Map(stashed().map((row) => [row.id, describeStorage(row, containers)]));
  });
  const location = (row: IngredientRow) =>
    storageDescriptions().get(row.id) ?? describeStorage(row, storageContainers());
  const state = createListState(() => "ingredients", props);
  const { page, setPage, selected, setSelected } = state;
  const tableExport = createTableExport(
    "ingredients",
    selected,
    () => props.preferences.language,
    (target) => props.onExchange?.(target)
  );
  const openDetails = (row: IngredientRow) => props.onOpen(row, false);
  const search = () => state.filters().query;
  const kind = () => state.filters().kind;
  const manufacturer = () => state.filters().manufacturer;
  const manufacturers = createMemo(() => [...new Set(stashed().map((row) => row.manufacturer))].sort());
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const number = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : formatDecimal(value, props.preferences.language);
  const layout = () => props.preferences.ingredientLayout;
  const updateLayout = (next: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      ingredientLayout: { ...next, order: [...next.order], hidden: [...next.hidden] }
    });
  const prepared = createMemo(() =>
    stashed().map((row) => {
      const context = props.store.context();
      const locations = resolveStorageLocations(row);
      const categories = row.categories_csv?.split(",").filter(Boolean) ?? [];
      return {
        row,
        categories,
        storage: locations.map((location) => location.storage_container_id),
        search: [
          row.manufacturer,
          row.name,
          row.id,
          row.kind,
          batchSearch(row),
          categorySearchText(categories, context?.categories.entries ?? []),
          ...locations.map((location) => {
            const container = storageContainers().get(location.storage_container_id);
            return [container?.code, container?.name, location.storage_position].filter(Boolean).join(" ");
          })
        ].join(" ")
      };
    })
  );
  const categoryCount = createMemo(() => maxCategoryCount(prepared()));
  const hasBatches = createMemo(() => stashed().some((row) => row.production_batches?.length));
  const hasRanges = createMemo(() => stashed().some((row) => row.steep_days_max != null));
  const hasAtfRange = createMemo(() => stashed().some((row) => row.atf_summary || row.atf_stats_json));
  const hasDosage = createMemo(() =>
    stashed().some(
      (row) => row.user_single_pct != null || row.user_recommended_pct != null || row.user_max_pct != null
    )
  );
  const columns = createMemo<TableColumn<IngredientRow>[]>(() => {
    const definition = (
      id: keyof Pick<IngredientRow, "name" | "manufacturer" | "kind" | "rating">,
      weight: number
    ): TableColumn<IngredientRow> => ({
      id,
      label: props.workflow(`labels.stashColumns.${id}`),
      weight,
      ...listColumnSizes[id],
      value: (row) => row[id]
    });
    const numeric = (
      id: "nic" | "stock" | "singlePct" | "recommendedPct" | "maxPct" | "density",
      field: keyof IngredientRow,
      unit = ""
    ): TableColumn<IngredientRow> => ({
      id,
      label: props.workflow(`labels.stashColumns.${id}`),
      weight: 8,
      ...(id === "nic"
        ? listColumnSizes.nicotine
        : id === "stock"
          ? listColumnSizes.stock
          : id === "density" || hasDosage()
            ? listColumnSizes.dosage
            : listColumnSizes.emptyDosage),
      value: (row) => `${number(row[field] as number | null)}${row[field] == null ? "" : unit}`,
      sortValue: (row) => Number(row[field] ?? -1)
    });
    return [
      {
        ...definition("kind", 9),
        value: (row) => props.workflow(`labels.typeColor.${row.kind}`),
        content: (row) => (
          <span style={typeColorStyle(row.kind)}>{props.workflow(`labels.typeColor.${row.kind}`)}</span>
        )
      },
      definition("manufacturer", 12),
      {
        ...definition("name", 24),
        content: (row) => (
          <button type="button" class="cell-link" title={row.name} onClick={() => openDetails(row)}>
            {row.name}
          </button>
        )
      },
      {
        ...definition("rating", 12),
        value: (row) => `${number(row.rating)} / 5`,
        sortValue: (row) => row.rating,
        content: (row) => (
          <StarRating
            tone="ingredient"
            label={props.workflow("ui.recipe.rating")}
            value={row.rating}
            disabled={props.blocked}
            onChange={(rating) =>
              void props.store.rate(selected().has(row.id) ? [...selected()] : [row.id], rating)
            }
          />
        )
      },
      numeric("nic", "nic_strength_mg_ml"),
      numeric("stock", "stock_ml", " ml"),
      {
        id: "steepDays",
        label: props.workflow("labels.stashColumns.steepDays"),
        weight: 10,
        ...listColumnSizes.steepDays,
        preferredWidth: hasRanges() ? 58 : listColumnSizes.steepDays.preferredWidth,
        value: (row) =>
          row.steep_days === null
            ? "—"
            : `${row.steep_days}${row.steep_days_max !== null ? `–${row.steep_days_max}` : ""}`,
        sortValue: (row) => row.steep_days ?? -1
      },
      {
        id: "aroma",
        label: props.workflow("labels.stashColumns.aroma"),
        weight: 10,
        ...aromaColumnSize(categoryCount()),
        value: (row) =>
          (row.categories_csv ?? "")
            .split(",")
            .map(
              (id) => props.store.context()?.categories.entries.find((entry) => entry.id === id)?.label ?? id
            )
            .join(", "),
        content: (row) => (
          <span class="category-cell">
            <For each={(row.categories_csv ?? "").split(",")}>
              {(id) => {
                const category = () =>
                  props.store.context()?.categories.entries.find((entry) => entry.id === id);
                return (
                  <Show when={iconSource(category())} fallback={category()?.label}>
                    <img class="category-icon" src={iconSource(category())} alt={category()?.label ?? ""} />
                  </Show>
                );
              }}
            </For>
          </span>
        )
      },
      numeric("singlePct", "user_single_pct", " %"),
      numeric("recommendedPct", "user_recommended_pct", " %"),
      numeric("maxPct", "user_max_pct", " %"),
      {
        id: "atfAverage",
        label: props.workflow("labels.stashColumns.atfAverage"),
        weight: 9,
        ...listColumnSizes.dosage,
        value: (row) => (atfUsage(row).average === null ? "—" : `${number(atfUsage(row).average)} %`),
        content: (row) =>
          row.kind === "Flavor" && props.onAtfUsage ? (
            <button
              type="button"
              class="cell-link"
              disabled={props.blocked}
              title={atfUsageText(props.preferences.language)("action")}
              onClick={() => props.onAtfUsage?.(row.id)}
            >
              {atfUsage(row).average === null ? "—" : `${number(atfUsage(row).average)} %`}
            </button>
          ) : (
            "—"
          ),
        sortValue: (row) => atfUsage(row).average ?? -1
      },
      {
        id: "atfRecommended",
        label: props.workflow("labels.stashColumns.atfRecommended"),
        weight: 12,
        ...listColumnSizes.dosageRange,
        preferredWidth: hasAtfRange() ? listColumnSizes.dosageRange.preferredWidth : 64,
        value: (row) => {
          const usage = atfUsage(row);
          return usage.minimum === null ? "—" : `${number(usage.minimum)}–${number(usage.maximum)} %`;
        }
      },
      {
        id: "pgvg",
        label: props.workflow("labels.stashColumns.pgvg"),
        weight: 9,
        ...listColumnSizes.ratio,
        value: (row) => `${number(row.pg_pct)}/${number(row.vg_pct)}`
      },
      numeric("density", "density_g_ml"),
      {
        id: "price",
        label: props.workflow("labels.stashColumns.price"),
        weight: 10,
        ...listColumnSizes.price,
        preferredWidth: 66,
        value: (row) =>
          number(
            row.cost_per_ml ??
              (row.purchase_cost !== null && (row.purchase_volume_ml ?? 0) > 0
                ? row.purchase_cost / row.purchase_volume_ml!
                : null)
          )
      },
      {
        id: "storage",
        label: props.workflow("labels.stashColumns.storage"),
        weight: 11,
        ...listColumnSizes.storage,
        value: (row) => location(row).text || "—",
        title: (row) => location(row).title,
        content: (row) => <StorageBadge location={location(row)} />
      },
      {
        ...batchColumn(props.text, openDetails),
        preferredWidth: hasBatches() ? listColumnSizes.batch.preferredWidth : 64
      },
      {
        id: "url",
        label: props.workflow("labels.stashColumns.url"),
        weight: 16,
        ...listColumnSizes.link,
        value: (row) => row.url?.trim() || "—",
        content: (row) => (
          <Show when={row.url?.trim()} fallback="—">
            <button
              type="button"
              class="cell-link"
              title={row.url ?? ""}
              aria-label={props.workflow("ui.actions.openInBrowser")}
              disabled={props.blocked || !props.onOpenLink}
              onClick={(event) => {
                event.stopPropagation();
                props.onOpenLink?.(row.id, row.row_revision ?? 0);
              }}
            >
              {props.workflow("ui.table.link")}
            </button>
          </Show>
        )
      }
    ];
  });
  const filtered = createMemo(() => {
    const filter = state.filters();
    const categoriesFilter = selectedCategories(filter);
    return prepared()
      .filter(
        ({ row, search, storage, categories }) =>
          matchesSearch(search, filter.query) &&
          (!filter.kind || row.kind === filter.kind) &&
          (!filter.manufacturer ||
            row.manufacturer.trim().toLowerCase() === filter.manufacturer.trim().toLowerCase()) &&
          matchesRating(row.rating, filter.rating) &&
          matchesCategory(categories, categoriesFilter) &&
          matchesStorage(storage, filter.storage)
      )
      .map(({ row }) => row);
  });
  const sorted = createMemo(() =>
    sortTableRows(filtered(), columns(), layout().sort, props.preferences.language)
  );
  const pageCount = () => Math.max(1, Math.ceil(sorted().length / props.preferences.ingredientPageSize));
  const currentPage = () => Math.min(page(), pageCount() - 1);
  const rows = () =>
    sorted().slice(
      currentPage() * props.preferences.ingredientPageSize,
      (currentPage() + 1) * props.preferences.ingredientPageSize
    );
  createEffect(() => {
    const existing = stashed();
    if (props.store.context()) setSelected((previous) => retainSelection(existing, previous));
  });
  createEffect(() => {
    if (props.store.context()) setPage(currentPage());
  });
  return (
    <section
      class="list-page"
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
      aria-label={props.text("ingredients")}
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
        <select
          class="ingredient-type-filter"
          aria-label={props.workflow("labels.stashColumns.kind")}
          value={kind()}
          onChange={(event) => {
            state.update({ kind: event.currentTarget.value as ReturnType<typeof state.filters>["kind"] });
            setPage(0);
          }}
        >
          <option value="">
            {props.workflow("labels.stashColumns.kind")}: {props.workflow("all")}
          </option>
          <For each={["Flavor", "Nicotine", "Other", "PG", "VG"] as const}>
            {(value) => <option value={value}>{props.workflow(`labels.typeColor.${value}`)}</option>}
          </For>
        </select>
        <ManufacturerFilter
          value={manufacturer()}
          onChange={(manufacturer) => state.update({ manufacturer })}
          manufacturers={manufacturers()}
          text={props.workflow}
        />
        <RatingFilter
          mount={props.mount}
          value={state.filters().rating}
          onChange={(rating) => state.update({ rating })}
          text={props.workflow}
        />
        <CategoryFilter
          value={selectedCategories(state.filters())}
          onChange={(categories) => state.update({ categories })}
          categories={props.store.context()?.categories.entries ?? []}
          language={props.preferences.language}
          mount={props.mount}
          text={props.workflow}
        />
        <StorageFilter
          value={state.filters().storage}
          onChange={(storage) => state.update({ storage })}
          containers={props.store.context()?.storage ?? []}
          text={props.workflow}
        />
        <div class="table-actions">
          <TableLayoutControls
            tableKey="ingredients"
            columns={columns()}
            layout={layout()}
            onLayout={updateLayout}
            defaultDensity={props.preferences.density}
            text={props.text}
            mount={props.mount}
          />
          <ExchangeActions
            language={props.preferences.language}
            blocked={props.blocked}
            onImport={
              props.onExchange
                ? () => props.onExchange?.({ mode: "import", group: "ingredients", ids: null })
                : undefined
            }
            onExport={props.onExchange ? () => tableExport.open() : undefined}
          />
          <button
            type="button"
            class="icon-button"
            aria-label={props.workflow("ui.ingredient.addWindowTitle")}
            data-ingredient-add
            title={props.workflow("ui.ingredient.addWindowTitle")}
            disabled={!props.store.context() || props.blocked}
            onClick={() => props.onOpen(newIngredient(props.defaults), true)}
          >
            <Icon name="add" />
          </button>
        </div>
      </header>
      <Show when={props.store.error()}>
        {(code) => (
          <StatusMessage
            level="error"
            actions={[
              {
                id: "retry",
                label: props.workflow("ui.common.retry"),
                disabled: props.blocked,
                run: () => void props.store.load()
              }
            ]}
          >
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <DataTable
        rowHighlight={(row) =>
          functionColors(props.preferences).stockAlarmEnabled && isStockAlarmReached(row)
            ? {
                background: "var(--stock-alarm)",
                description: colorText(props.preferences.language)("ui.settings.stockAlarmTitle")
              }
            : undefined
        }
        scrollState={state.scroll()}
        scrollReady={Boolean(props.store.context())}
        label={props.text("ingredients")}
        tableKey="ingredients"
        rows={rows()}
        columns={columns()}
        rowId={(row) => row.id}
        language={props.preferences.language}
        text={props.text}
        layout={{ ...layout(), density: layout().density ?? props.preferences.density }}
        onLayout={updateLayout}
        selection={selected()}
        selectionRows={filtered()}
        onSelection={setSelected}
        onContextMenu={(row, point) =>
          setMenu({
            ...point,
            actions: [
              { label: props.text("ingredientDetails"), icon: "info", run: () => openDetails(row) },
              { label: props.text("edit"), icon: "edit", run: () => props.onOpen(row, true) },
              ...(props.onAtfUsage && !props.blocked && !props.store.busy()
                ? [
                    {
                      label: atfUsageText(props.preferences.language)("action"),
                      icon: "statistics" as const,
                      run: () => props.onAtfUsage?.(row.id)
                    }
                  ]
                : []),
              ...(row.kind === "Flavor" && props.onAromaMap && !props.blocked && !props.store.busy()
                ? [
                    {
                      label: aromaMapText(props.preferences.language)("openAromaMap"),
                      icon: "aromaMap" as const,
                      run: () => props.onAromaMap?.(row.id)
                    }
                  ]
                : []),
              ...labelMenu(
                { kind: "ingredient", id: row.id },
                props.text,
                props.onLabel,
                props.blocked || props.store.busy()
              ),
              ...(props.onExchange && !props.blocked && !props.store.busy()
                ? tableExport.menu(row.id, props.onCopyQr)
                : []),
              ...metadataMenuActions({
                group: "ingredients",
                stockEditable: props.store.context()?.packageManagementEnabled === false,
                targetId: row.id,
                rows: stashed(),
                selected: selected(),
                blocked: props.blocked,
                text: props.workflow,
                open: props.onMetadata
              }),
              ...packageMenu({
                group: "ingredients",
                rows: stashed(),
                selected: selected(),
                targetId: row.id,
                enabled: props.store.context()?.packageManagementEnabled === true,
                blocked: props.blocked,
                text: props.workflow,
                open: props.onPackages
              }),
              ...listActionMenu({
                group: "ingredients",
                rows: stashed(),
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
        page={currentPage()}
        pageSize={props.preferences.ingredientPageSize}
        onPage={setPage}
        text={props.text}
        onPageSize={(size) => {
          state.resetScroll();
          setPage(0);
          props.onPreferences({ ...props.preferences, ingredientPageSize: size });
        }}
      />
      <Show when={menu()}>
        {(current) => <ContextMenu {...current()} onClose={() => setMenu(null)} mount={props.mount()} />}
      </Show>
    </section>
  );
}
