import type { LabelEntry } from "../labels/entry";
import { batchColumn, batchSearch, labelMenu } from "../labels/batches";
import { aromaColumnSize, listColumnSizes, maxCategoryCount } from "../lists/column-sizes";
import { formatDate } from "../../format-date";
import { StorageBadge } from "../../components/StorageBadge";
import { describeStorage, type StorageDescription } from "../storage/presentation";
import { TablePagination } from "../../components/TablePagination";
import { formatDecimal } from "../../format-number";
import { createTableExport, ExchangeActions, type CopyEntryQr } from "../exchange/ExchangeActions";
import type { ExchangeTarget } from "../exchange/ExchangePanel";
import { useCategoryIcon } from "../../components/CategoryImages";
import { functionColors } from "../../../shared/application/function-colors-contract";
import { liquidSteepStatus } from "../../../shared/application/row-signals";
import { steepLabel } from "../colors/presentation";
import { colorText } from "../colors/text";
import { createListState, type ListSession } from "../lists/state";
import { CategoryFilter, RatingFilter, StorageFilter, TagFilter } from "../lists/Filters.tsx";
import {
  matchesCategory,
  selectedCategories,
  matchesRating,
  matchesStorage,
  matchesTag,
  parseRecipeTags,
  tagOptions
} from "../lists/filters";
import { costLabel } from "./cost";
import { normalizeIngredientSearchQuery } from "./ingredient-search";
import { packageMenu, type PackageHandler } from "../packages/menu";
import { createEffect } from "solid-js";
import { retainSelection } from "../list-actions/selection";
import { listActionMenu, type ListActionHandler } from "../list-actions/menu";
import { metadataMenuActions } from "../metadata/menu";
import type { MetadataAction, MetadataSelection } from "../../../shared/application/metadata-contract";
import { StatusMessage } from "../../status/Status";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { WorkspacePreferences, IngredientContext } from "../../../shared/application/workspace-contract";
import { resolveStorageLocations } from "../../../shared/storage-location";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { StarRating } from "../../components/StarRating";
import { InlineName } from "../../components/InlineName";
import { Icon } from "../../components/Icon";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import type { LabelKey } from "../../labels";
import { type TableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { errorText, type WorkflowText } from "../text";
import type { CalculatorStore } from "./store";
import type { LiquidSummary } from "../../../shared/liquid-inventory";

type LibraryRow = {
  id: string;
  name: string;
  rating: number;
  stock: number;
  days: number;
  started: string | null;
  categories: string[];
  tags: string;
  parsedTags: string[];
  search: string;
  storage: StorageDescription;
  packages: number;
  storageIds: string[];
  nicotine: number | null;
  pg: number | null;
  vg: number | null;
  updated: string | null;
  productionCost?: LiquidSummary["production_cost"];
  production_batches?: LiquidSummary["production_batches"];
};
export function LibraryPage(props: {
  session?: ListSession;
  page: "recipes" | "premixes" | "liquids";
  store: CalculatorStore;
  context: IngredientContext | null;
  preferences: WorkspacePreferences;
  onPreferences: (preferences: WorkspacePreferences) => void;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onMetadata: (selection: MetadataSelection, action: MetadataAction) => void;
  onListAction?: ListActionHandler;
  onPackages?: PackageHandler;
  onExchange?: (target: ExchangeTarget) => void;
  onCopyQr?: CopyEntryQr;
  onLabel?: (entry: LabelEntry) => void;
  blocked: boolean;
  onOpen: (id: string) => void;
  onDetails: (id: string, liquid: boolean) => void;
  onMixRecipe: (id: string) => void;
  onMixPremix: (id: string) => void;
}) {
  const iconSource = useCategoryIcon();
  const state = createListState(() => props.page, props);
  const { page, setPage, selected, setSelected } = state;
  const tableExport = createTableExport(
    "recipes",
    selected,
    () => props.preferences.language,
    (target) => props.onExchange?.(target)
  );
  const openDetails = (row: LibraryRow) => props.onDetails(row.id, props.page === "liquids");
  const search = () => state.filters().query;
  const query = createMemo(() => normalizeIngredientSearchQuery(search()));
  const ratingFilter = createMemo(() => state.filters().rating);
  const categoryFilter = createMemo(() => selectedCategories(state.filters()), undefined, {
    equals: (left, right) => left.length === right.length && left.every((id, index) => id === right[index])
  });
  const tagFilter = createMemo(() => state.filters().tag);
  const storageFilter = createMemo(() => state.filters().storage);
  const status = createMemo(() => state.filters().status);
  const language = createMemo(() => props.preferences.language);
  const size = () => props.preferences.libraryPageSizes?.[props.page] ?? 50;
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60000);
  onCleanup(() => clearInterval(timer));
  const format = (value: number | null, maximumFractionDigits = 3) =>
    value === null ? "—" : formatDecimal(value, props.preferences.language, maximumFractionDigits);
  const layout = () => props.preferences.tableLayouts[props.page];
  const sort = createMemo(() => layout().sort, undefined, {
    equals: (left, right) => left?.id === right?.id && left?.direction === right?.direction
  });
  const updateLayout = (next: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      tableLayouts: {
        ...props.preferences.tableLayouts,
        [props.page]: { ...next, order: [...next.order], hidden: [...next.hidden] }
      }
    });
  const storageContainers = createMemo(
    () => new Map((props.context?.storage ?? []).map((container) => [container.id, container]))
  );
  const categoryLabels = createMemo(
    () => new Map((props.context?.categories.entries ?? []).map((entry) => [entry.id, entry.label]))
  );
  const rows = createMemo<LibraryRow[]>(() =>
    props.page === "liquids"
      ? props.store.liquids().map((row) => ({
          id: row.id,
          production_batches: row.production_batches,
          name: row.name,
          rating: 0,
          stock: row.stock_ml,
          days: row.steep_days,
          started: row.steep_started_at,
          categories: row.categories_csv?.split(",").filter(Boolean) ?? [],
          tags: "",
          parsedTags: [],
          search: normalizeIngredientSearchQuery(
            `${row.name} ${row.aroma_names.join(" ")} ${batchSearch(row)}`
          ),
          storageIds: resolveStorageLocations({
            ...row,
            recipe_package_management_enabled: props.store.context()?.recipePackageManagementEnabled ? 1 : 0
          }).map((location) => location.storage_container_id),
          storage: describeStorage(
            {
              ...row,
              recipe_package_management_enabled: props.store.context()?.recipePackageManagementEnabled ? 1 : 0
            },
            storageContainers()
          ),
          packages: row.package_count,
          nicotine: row.nic_mg_ml,
          pg: row.pg_pct,
          vg: row.vg_pct,
          updated: row.mixed_at,
          productionCost: row.production_cost
        }))
      : props.store
          .recipes()
          .filter((row) => Boolean(row.is_premix) === (props.page === "premixes"))
          .map((row) => ({
            id: row.id,
            production_batches: row.production_batches,
            name: row.name,
            rating: row.rating,
            stock: row.premix_stock_ml ?? 0,
            days: row.steep_days ?? 0,
            started: null,
            categories: row.categories_csv?.split(",").filter(Boolean) ?? [],
            tags: row.tags_csv ?? "",
            parsedTags: parseRecipeTags(row.tags_csv ?? ""),
            search: normalizeIngredientSearchQuery(
              [
                row.name,
                row.tags_csv,
                row.notes,
                batchSearch(row),
                (row.categories_csv?.split(",").filter(Boolean) ?? [])
                  .flatMap((id) => [id, categoryLabels().get(id)?.trim() ?? ""])
                  .join(" ")
              ].join(" ")
            ),
            storageIds: resolveStorageLocations(row).map((location) => location.storage_container_id),
            storage: describeStorage(row, storageContainers()),
            packages: 0,
            nicotine: row.target_nic_mg_ml,
            pg: row.target_pg_pct,
            vg: row.target_vg_pct,
            updated: row.updated_at ?? ""
          }))
  );
  const remaining = (row: LibraryRow) =>
    row.started
      ? Math.max(0, Math.ceil((Date.parse(row.started) + row.days * 86400000 - now()) / 86400000))
      : null;
  const steepDoneHideDays = createMemo(() => functionColors(props.preferences).steepDoneHideDays);
  const steepStatuses = createMemo(() => {
    if (props.page !== "liquids") return new Map<string, ReturnType<typeof liquidSteepStatus>>();
    const colors = { steepDoneHideDays: steepDoneHideDays() };
    const timestamp = now();
    return new Map(
      rows().map((row) => [row.id, liquidSteepStatus(row.days, row.started, timestamp, colors)])
    );
  });
  const maturation = (row: LibraryRow) =>
    steepLabel(steepStatuses().get(row.id) ?? null, colorText(props.preferences.language)) ??
    (remaining(row) === null
      ? props.workflow("ui.liquids.notStarted")
      : remaining(row) === 0
        ? props.workflow("ui.liquids.ready")
        : props.workflow("ui.recipe.readyInDays", { days: remaining(row)! }));
  const categoryCount = createMemo(() => maxCategoryCount(rows()));
  const categories = (row: LibraryRow) =>
    row.categories.map((id) => props.context?.categories.entries.find((category) => category.id === id));
  const columns = createMemo<TableColumn<LibraryRow>[]>(() => {
    const result: TableColumn<LibraryRow>[] = [
      {
        id: "name",
        label: props.workflow("labels.recipeColumns.name"),
        weight: 28,
        ...listColumnSizes.name,
        value: (row) => row.name,
        content: (row) => (
          <InlineName
            value={row.name}
            label={props.workflow("ui.table.name")}
            disabled={props.blocked}
            onSave={(name) => props.store.rename(row.id, name, props.page === "liquids")}
          />
        )
      },
      ...(props.page !== "liquids"
        ? [
            {
              id: "rating",
              label: props.workflow("labels.recipeColumns.rating"),
              weight: 14,
              ...listColumnSizes.rating,
              value: (row: LibraryRow) => row.rating,
              content: (row: LibraryRow) => (
                <StarRating
                  label={props.workflow("ui.recipe.rating")}
                  value={row.rating}
                  disabled={props.blocked}
                  onChange={(stars) =>
                    void props.store.rate(selected().has(row.id) ? [...selected()] : [row.id], stars)
                  }
                />
              )
            }
          ]
        : []),
      {
        id: "steepDays",
        label: props.workflow("labels.recipeColumns.steepDays"),
        weight: 10,
        ...listColumnSizes.steepDays,
        value: (row) => row.days
      },
      {
        id: "aroma",
        label: props.workflow("labels.recipeColumns.aroma"),
        weight: 13,
        ...aromaColumnSize(categoryCount()),
        value: (row) =>
          categories(row)
            .map((category) => category?.label ?? "")
            .join(", "),
        content: (row) => (
          <span class="category-icons">
            <For each={categories(row)}>
              {(category) => (
                <Show when={iconSource(category)}>
                  <img src={iconSource(category)} alt={category?.label ?? ""} />
                </Show>
              )}
            </For>
          </span>
        )
      }
    ];
    if (props.page === "liquids")
      result.push(
        {
          id: "readyIn",
          label: props.workflow("ui.liquids.maturation"),
          weight: 15,
          ...listColumnSizes.maturation,
          value: maturation,
          title: (row) =>
            row.started && Number.isFinite(Date.parse(row.started))
              ? `${props.workflow("ui.liquids.steepStart")}: ${formatDate(row.started, props.preferences.language, true)} (${maturation(row)})`
              : maturation(row),
          sortValue: (row) => remaining(row) ?? -1
        },
        {
          id: "nicMg",
          label: "mg/ml",
          weight: 9,
          ...listColumnSizes.nicotine,
          value: (row) => format(row.nicotine),
          sortValue: (row) => row.nicotine ?? -1
        },
        {
          id: "pgvg",
          label: "PG/VG",
          weight: 10,
          ...listColumnSizes.ratio,
          value: (row) => `${format(row.pg)}/${format(row.vg)}`
        },
        {
          id: "packages",
          label: props.workflow("ui.liquids.packages"),
          weight: 9,
          ...listColumnSizes.packageCount,
          value: (row) =>
            props.store.context()?.recipePackageManagementEnabled ? format(row.packages, 0) : "—",
          sortValue: (row) => (props.store.context()?.recipePackageManagementEnabled ? row.packages : -1)
        }
      );
    else
      result.push(
        {
          id: "type",
          label: props.workflow("ui.table.type"),
          weight: 9,
          ...listColumnSizes.kind,
          value: () => props.workflow(props.page === "premixes" ? "ui.kind.premix" : "ui.kind.recipe")
        },
        {
          id: "nicMg",
          label: props.workflow("labels.recipeColumns.nicMg"),
          weight: 9,
          ...listColumnSizes.nicotine,
          value: (row) => format(row.nicotine, 2),
          sortValue: (row) => row.nicotine ?? -1
        },
        {
          id: "tags",
          label: props.workflow("labels.recipeColumns.tags"),
          weight: 17,
          ...listColumnSizes.tags,
          value: (row) => row.tags
        }
      );
    if (props.page !== "recipes")
      result.push(
        {
          id: "premixStock",
          label: props.workflow("labels.recipeColumns.premixStock"),
          weight: 12,
          ...listColumnSizes.stock,
          value: (row) => `${format(row.stock)} ml`,
          sortValue: (row) => row.stock
        },
        {
          id: "storage",
          label: props.workflow("labels.recipeColumns.storage"),
          weight: 12,
          ...listColumnSizes.storage,
          value: (row) => row.storage.text || "—",
          title: (row) => row.storage.title,
          content: (row) => <StorageBadge location={row.storage} />
        },
        batchColumn(props.text, openDetails, props.page === "premixes" ? props.text("noPremixBatch") : "")
      );
    if (props.page === "liquids")
      result.push({
        id: "cost",
        label: props.workflow("labels.stashColumns.price"),
        weight: 14,
        ...listColumnSizes.price,
        value: (row) =>
          row.productionCost
            ? costLabel(
                { ...row.productionCost, missingRows: row.productionCost.complete ? 0 : 1, overflow: false },
                props.preferences.language,
                row.productionCost.currency
              )
            : "—",
        sortValue: (row) =>
          !row.productionCost || (!row.productionCost.complete && !row.productionCost.knownRows)
            ? -1
            : row.productionCost.totalMicros
      });
    else
      result.push({
        id: "cost",
        label: props.workflow("labels.recipeColumns.cost"),
        weight: 14,
        ...listColumnSizes.price,
        value: (row) => {
          const cost = props.store.recipeCosts().get(row.id)?.estimate;
          return cost
            ? costLabel(cost, props.preferences.language, props.store.context()?.currency ?? "EUR")
            : "—";
        },
        sortValue: (row) => {
          const cost = props.store.recipeCosts().get(row.id)?.estimate;
          return !cost || cost.overflow || (!cost.complete && !cost.knownRows) ? -1 : cost.totalMicros;
        }
      });
    result.push({
      id: "updatedAt",
      label: props.workflow(props.page === "liquids" ? "ui.liquids.mixed" : "labels.recipeColumns.updatedAt"),
      weight: 16,
      ...listColumnSizes.updatedAt,
      value: (row) => formatDate(row.updated, props.preferences.language),
      title: (row) => formatDate(row.updated, props.preferences.language, true),
      sortValue: (row) => Date.parse(row.updated ?? "") || 0
    });
    return result;
  });
  const tags = createMemo(() => tagOptions(rows()));
  const filtered = createMemo(() => {
    const normalizedQuery = query();
    const selectedStatus = status();
    const rating = ratingFilter();
    const category = categoryFilter();
    const tag = tagFilter();
    const storage = storageFilter();
    return rows().filter(
      (row) =>
        (!normalizedQuery || row.search.includes(normalizedQuery)) &&
        matchesCategory(row.categories, category) &&
        (props.page === "recipes" || matchesStorage(row.storageIds, storage)) &&
        (props.page === "liquids"
          ? !selectedStatus ||
            (selectedStatus === "stock" && row.stock > 0) ||
            (selectedStatus === "ready" && remaining(row) === 0) ||
            (selectedStatus === "steeping" && (remaining(row) ?? 0) > 0)
          : matchesRating(row.rating, rating) && matchesTag(row.parsedTags, tag))
    );
  });
  const sorted = createMemo(() => sortTableRows(filtered(), columns(), sort(), language()));
  const pages = () => Math.max(1, Math.ceil(sorted().length / size()));
  const current = () => Math.min(page(), pages() - 1);
  createEffect(() => {
    const existing = rows();
    if (props.store.listsReady(props.page)) setSelected((previous) => retainSelection(existing, previous));
  });
  createEffect(() => {
    if (props.store.listsReady(props.page)) setPage(current());
  });
  return (
    <section
      class="list-page"
      inert={props.store.busy()}
      aria-busy={props.store.busy() || props.store.listsLoading(props.page)}
      aria-label={props.text(props.page)}
    >
      <header class="list-toolbar">
        <label class="search-field">
          <Icon name="search" />
          <input
            type="search"
            maxLength={500}
            aria-label={props.text("search")}
            placeholder={
              props.page === "liquids" ? props.workflow("ui.liquids.search") : props.text("search")
            }
            value={search()}
            onInput={(event) => {
              state.update({ query: event.currentTarget.value });
              setPage(0);
            }}
          />
        </label>
        <Show
          when={props.page !== "liquids"}
          fallback={
            <select
              aria-label={props.workflow("ui.liquids.filter")}
              value={status()}
              onChange={(event) => {
                state.update({
                  status: event.currentTarget.value as ReturnType<typeof state.filters>["status"]
                });
                setPage(0);
              }}
            >
              <option value="">{props.workflow("ui.liquids.all")}</option>
              <option value="stock">{props.workflow("ui.liquids.inStock")}</option>
              <option value="ready">{props.workflow("ui.liquids.ready")}</option>
              <option value="steeping">{props.workflow("ui.liquids.steeping")}</option>
            </select>
          }
        >
          <RatingFilter
            mount={props.mount}
            value={state.filters().rating}
            onChange={(rating) => state.update({ rating })}
            text={props.workflow}
          />
          <TagFilter
            value={state.filters().tag}
            onChange={(tag) => state.update({ tag })}
            tags={tags()}
            text={props.workflow}
          />
        </Show>
        <CategoryFilter
          value={categoryFilter()}
          onChange={(categories) => state.update({ categories, category: "" })}
          categories={props.context?.categories.entries ?? []}
          language={language()}
          mount={props.mount}
          text={props.workflow}
        />
        <Show when={props.page !== "recipes"}>
          <StorageFilter
            value={state.filters().storage}
            onChange={(storage) => state.update({ storage })}
            containers={props.context?.storage ?? []}
            text={props.workflow}
          />
        </Show>
        <div class="table-actions">
          <TableLayoutControls
            tableKey={props.page}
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
              props.page === "recipes" && props.onExchange
                ? () =>
                    props.onExchange?.({
                      mode: "import",
                      group: props.page as "recipes" | "premixes",
                      ids: null
                    })
                : undefined
            }
            onExport={props.page === "recipes" && props.onExchange ? () => tableExport.open() : undefined}
          />
        </div>
      </header>
      <Show when={props.store.error(props.page)}>
        {(code) => (
          <StatusMessage
            level="error"
            actions={[
              {
                id: "retry",
                label: props.workflow("ui.common.retry"),
                disabled: props.blocked,
                run: () => props.store.load()
              }
            ]}
          >
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <DataTable
        rowHighlight={(row) => {
          const stage = props.page === "liquids" ? steepStatuses().get(row.id)?.rowStage : null;
          return stage ? { background: `var(--steep-${stage})`, description: maturation(row) } : undefined;
        }}
        scrollState={state.scroll()}
        scrollReady={props.store.listsReady(props.page)}
        emptyText={!props.store.listsReady(props.page) ? props.workflow("ui.common.loading") : undefined}
        label={props.text(props.page)}
        tableKey={props.page}
        rows={sorted().slice(current() * size(), (current() + 1) * size())}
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
              {
                icon: "info",
                label: props.workflow(
                  props.page === "liquids" ? "ui.liquids.details" : "ui.actions.viewDetails"
                ),
                run: () => openDetails(row)
              },
              ...(props.page === "recipes"
                ? [
                    {
                      icon: "calculator" as const,
                      label: props.workflow("ui.actions.openInCalculator"),
                      run: () => props.onOpen(row.id)
                    }
                  ]
                : []),
              ...(props.page === "recipes"
                ? [
                    {
                      icon: "reset" as const,
                      label: props.workflow(
                        props.store.context()?.inventoryAutomationEnabled
                          ? "ui.actions.restartSteeping"
                          : "ui.liquids.create"
                      ),
                      run: () => props.onMixRecipe(row.id)
                    }
                  ]
                : []),
              ...(props.page === "premixes"
                ? [
                    {
                      icon: "reset" as const,
                      label: props.workflow("ui.actions.mixFromStock"),
                      run: () => props.onMixPremix(row.id)
                    }
                  ]
                : []),
              ...labelMenu(
                {
                  kind: props.page === "recipes" ? "recipe" : props.page === "liquids" ? "liquid" : "premix",
                  id: row.id
                },
                props.text,
                props.onLabel,
                props.blocked || props.store.busy()
              ),
              ...(props.page === "recipes" && props.onExchange && !props.blocked && !props.store.busy()
                ? tableExport.menu(row.id, props.onCopyQr)
                : []),
              ...(props.page !== "liquids"
                ? metadataMenuActions({
                    group: props.page,
                    stockEditable:
                      props.page === "premixes" &&
                      props.store.context()?.recipePackageManagementEnabled === false,
                    targetId: row.id,
                    rows: rows(),
                    selected: selected(),
                    blocked: props.blocked,
                    text: props.workflow,
                    open: props.onMetadata
                  })
                : []),
              ...(props.page !== "recipes"
                ? packageMenu({
                    group: props.page,
                    rows: rows(),
                    selected: selected(),
                    targetId: row.id,
                    enabled: props.store.context()?.recipePackageManagementEnabled === true,
                    blocked: props.blocked,
                    text: props.workflow,
                    open: props.onPackages
                  })
                : []),
              ...listActionMenu({
                group: props.page,
                rows: rows(),
                selected: selected(),
                targetId: row.id,
                blocked: props.blocked,
                text: props.workflow,
                run: props.onListAction,
                clearSelection: () => setSelected(new Set()),
                stockEditable:
                  props.page === "premixes" && props.store.context()?.recipePackageManagementEnabled === false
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
          props.onPreferences({
            ...props.preferences,
            libraryPageSizes: { ...props.preferences.libraryPageSizes, [props.page]: size }
          });
          setPage(0);
        }}
      />
      <Show when={menu()}>
        {(entry) => <ContextMenu {...entry()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
    </section>
  );
}
