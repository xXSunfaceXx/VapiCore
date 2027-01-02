import { createScrollLoader } from "../../components/createScrollLoader";
import { createSelectBinding } from "../../components/createSelectBinding";
import { formatDecimal } from "../../format-number";
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from "solid-js";
import type { CatalogRow } from "../../../shared/application/catalog-contract";
import type { IngredientRow } from "../../../shared/types";
import { StatusMessage } from "../../status/Status";
import type { LabelKey, Language } from "../../labels";
import type { CatalogStore } from "../catalog/store";
import { errorText, type WorkflowText } from "../text";
import { ingredientMatchesSearchQuery } from "./ingredient-search";
import { ingredientLabel, normalizeManufacturerFilterKey, normalizeManufacturerLabel } from "./manufacturer";
import {
  ingredientKindsFor,
  nicotineStrengthLabel,
  type IngredientChoice,
  type IngredientSelectionMode,
  type IngredientSelectionTarget
} from "./ingredient-selection";
import { typeColorStyle } from "../colors/presentation";
import { colorText } from "../colors/text";

export function IngredientPicker<Row extends IngredientChoice>(props: {
  rows: readonly Row[];
  target: IngredientSelectionTarget | undefined;
  allowedKinds?: readonly IngredientRow["kind"][];
  mode?: IngredientSelectionMode;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onSelect: (ingredient: Row | null) => void;
  catalog?: CatalogStore;
  highlightOwned?: boolean;
  onCatalogSelect?: (flavor: CatalogRow) => void;
  plannedFlavorId?: number;
  showStock?: boolean;
  showNicotineStrength?: boolean;
  allowUnknownManufacturer?: boolean;
  disabled: boolean;
}) {
  const [search, setSearch] = createSignal("");
  const [visibleCount, setVisibleCount] = createSignal(50);
  const [manufacturer, setManufacturer] = createSignal("");
  const [kind, setKind] = createSignal<IngredientRow["kind"] | "">("");
  const [fromCatalog, setFromCatalog] = createSignal(untrack(() => !!props.plannedFlavorId));
  const disabled = () => props.disabled || !props.target;
  const targetKind = createMemo(() => props.target?.kind);
  const targetIdentity = createMemo(() =>
    JSON.stringify([props.target?.id, targetKind(), props.target?.base])
  );
  const kinds = createMemo(() =>
    ingredientKindsFor(props.target, props.mode).filter(
      (kind) => !props.allowedKinds || props.allowedKinds.includes(kind)
    )
  );
  const canChooseSource = () =>
    Boolean(
      props.catalog &&
      props.onCatalogSelect &&
      !props.target?.base &&
      !props.mode?.isPreMix &&
      kinds().includes("Flavor")
    );
  const catalog = createMemo(() => (fromCatalog() && canChooseSource() ? props.catalog : undefined));
  const changeSource = (useCatalog: boolean) =>
    batch(() => {
      setManufacturer("");
      setKind(kinds().length === 1 ? kinds()[0]! : "");
      if (useCatalog) setSearch((value) => value.slice(0, 200));
      setFromCatalog(useCatalog);
    });
  createEffect(
    on(
      () => [catalog(), search(), manufacturer(), props.language] as const,
      ([store, query, vendor, language], previous) => {
        store?.configure(
          {
            source: "atf",
            query,
            manufacturer: vendor || null,
            language,
            sort: { id: "name", direction: 1 }
          },
          previous?.[1] === query ? 0 : 180
        );
      }
    )
  );
  createEffect(
    on(catalog, (store) => {
      if (!store) return;
      store.activate();
      onCleanup(() => store.deactivate());
    })
  );
  const visibleKinds = createMemo<readonly IngredientRow["kind"][]>(() => (catalog() ? ["Flavor"] : kinds()));
  const visibleKind = () => (catalog() ? "Flavor" : kind());
  const kindSelection = createSelectBinding(visibleKind, () => visibleKinds());
  const candidates = createMemo(() =>
    props.rows.filter(
      (ingredient) =>
        kinds().includes(ingredient.kind) &&
        ingredient.name.trim() &&
        (props.allowUnknownManufacturer || ingredient.manufacturer.trim())
    )
  );
  const manufacturers = createMemo(() => {
    const store = catalog();
    if (store) return store.data()?.manufacturers.map((vendor) => [vendor, vendor] as const) ?? [];
    const language = props.language;
    const labels = new Map<string, string>();
    for (const ingredient of candidates()) {
      if (!ingredient.manufacturer.trim()) continue;
      labels.set(
        normalizeManufacturerFilterKey(ingredient.manufacturer),
        normalizeManufacturerLabel(ingredient.manufacturer)
      );
    }
    return [...labels].sort((first, second) => first[1].localeCompare(second[1], language));
  });
  const manufacturerSelection = createSelectBinding(manufacturer, () => manufacturers());
  const rows = createMemo(() => {
    if (catalog()) return [];
    const filtered = candidates().filter(
      (ingredient) =>
        (!kind() || ingredient.kind === kind()) &&
        (!manufacturer() || normalizeManufacturerFilterKey(ingredient.manufacturer) === manufacturer()) &&
        ingredientMatchesSearchQuery(ingredient, search())
    );
    const collator = new Intl.Collator(props.language, { numeric: true, sensitivity: "base" });
    return filtered.sort(
      (first, second) =>
        collator.compare(first.name, second.name) || collator.compare(first.manufacturer, second.manufacturer)
    );
  });
  createEffect(
    on(targetIdentity, () =>
      batch(() => {
        setSearch("");
        setManufacturer("");
      })
    )
  );
  createEffect(() => {
    const allowed = kinds();
    if (allowed.length === 1) setKind(allowed[0]!);
    else if (kind() && !allowed.includes(kind() as IngredientRow["kind"])) setKind("");
  });
  createEffect(() => {
    if (manufacturer() && !manufacturers().some(([key]) => key === manufacturer())) {
      setManufacturer("");
    }
  });
  type Option = Row | CatalogRow;
  const isCatalog = (row: Option): row is CatalogRow => "flavorId" in row;
  const owned = (row: Option) => isCatalog(row) && row.owned;
  const ownedLabel = createMemo(() => colorText(props.language)("ui.shopping.owned"));
  const visibleRows = createMemo<readonly Option[]>(() => {
    const store = catalog();
    if (!store) return rows().slice(0, visibleCount());
    if (store.readError()) return [];
    return store.data()?.rows.filter((row): row is CatalogRow => "flavorId" in row) ?? [];
  });
  const reset = () => JSON.stringify([fromCatalog(), search(), manufacturer(), kind(), targetIdentity()]);
  const scrollRef = createScrollLoader({
    ready: () => catalog()?.canLoadMore() ?? visibleCount() < rows().length,
    version: visibleRows,
    reset,
    load: () => {
      const store = catalog();
      if (store) void store.loadMore();
      else setVisibleCount((value) => Math.min(value + 50, rows().length));
    }
  });
  createEffect(on(reset, () => setVisibleCount(50)));
  const stock = (row: Option) => {
    if (isCatalog(row) && !row.owned) return props.workflow("calculatorFromCatalog");
    if (isCatalog(row) && row.stockMl === null) return "—";
    return formatDecimal((isCatalog(row) ? row.stockMl : row.stock_ml) ?? 0, props.language) + " ml";
  };
  const strength = (row: Option) =>
    !isCatalog(row) && props.showNicotineStrength && nicotineStrengthLabel(row, props.language);
  const rowKind = (row: Option) => (isCatalog(row) ? "Flavor" : row.kind);
  const select = (row: Option) => {
    if (disabled() || !visibleRows().includes(row)) return;
    if (isCatalog(row)) {
      const store = catalog();
      if (store && !store.loading() && !store.readError()) props.onCatalogSelect?.(row);
    } else props.onSelect(row);
  };
  return (
    <section class="calculator-ingredient-picker" classList={{ "has-source": canChooseSource() }}>
      <div class="ingredient-picker-tools">
        <input
          type="search"
          maxlength={catalog() ? 200 : 500}
          aria-label={props.text("search")}
          placeholder={props.text("search")}
          value={search()}
          disabled={disabled()}
          onInput={(event) => setSearch(event.currentTarget.value)}
        />
        <select
          ref={kindSelection}
          name="ingredient-picker-type"
          aria-label={props.workflow("ui.table.type")}
          title={props.workflow("ui.table.type")}
          value={visibleKind()}
          disabled={disabled() || visibleKinds().length === 1}
          on:pointerdown={(event) => {
            if (event.currentTarget.disabled) event.preventDefault();
          }}
          onChange={(event) => setKind(event.currentTarget.value as IngredientRow["kind"] | "")}
        >
          <Show when={visibleKinds().length !== 1}>
            <option value="">{props.workflow("all")}</option>
          </Show>
          <For each={visibleKinds()}>
            {(entry) => <option value={entry}>{props.workflow(`labels.typeColor.${entry}`)}</option>}
          </For>
        </select>
        <select
          ref={manufacturerSelection}
          name="ingredient-picker-manufacturer"
          aria-label={props.workflow("ui.table.manufacturer")}
          title={props.workflow("ui.table.manufacturer")}
          value={manufacturer()}
          disabled={disabled()}
          onChange={(event) => setManufacturer(event.currentTarget.value)}
        >
          <option value="">{props.workflow("ui.table.manufacturer")}</option>
          <For each={manufacturers()}>{([key, label]) => <option value={key}>{label}</option>}</For>
        </select>
        <Show when={canChooseSource()}>
          <select
            name="ingredient-picker-source"
            aria-label={props.workflow("calculatorSource")}
            title={props.workflow("calculatorSource")}
            value={catalog() ? "atf" : "stash"}
            disabled={disabled()}
            onChange={(event) => changeSource(event.currentTarget.value === "atf")}
          >
            <option value="stash">{props.workflow("calculatorStash")}</option>
            <option value="atf">{props.workflow("calculatorCatalog")}</option>
          </select>
        </Show>
      </div>
      <button
        type="button"
        class="ingredient-picker-clear"
        disabled={disabled() || !(props.target?.ingredientId || props.plannedFlavorId)}
        onClick={() => {
          if (!disabled()) props.onSelect(null);
        }}
      >
        {props.workflow("ui.bulkEdit.clearSelection")}
      </button>
      <ul ref={scrollRef} class="ingredient-picker-list" aria-label={props.text("ingredients")}>
        <Show when={catalog()?.readError() && !catalog()?.loading()}>
          <li>
            <button
              type="button"
              class="ingredient-picker-retry"
              disabled={disabled()}
              onClick={() => void catalog()?.reload()}
            >
              {props.workflow("ui.common.retry")}
            </button>
          </li>
        </Show>
        <For each={visibleRows()}>
          {(row) => (
            <li>
              <button
                type="button"
                class="ingredient-picker-option"
                classList={{ "is-owned": props.highlightOwned !== false && owned(row) }}
                aria-description={owned(row) ? ownedLabel() : undefined}
                data-ingredient-id={isCatalog(row) ? undefined : row.id}
                data-catalog-id={isCatalog(row) ? row.flavorId : undefined}
                disabled={disabled() || catalog()?.loading()}
                aria-pressed={
                  isCatalog(row)
                    ? props.plannedFlavorId === row.flavorId
                    : props.target?.ingredientId === row.id
                }
                title={[
                  ingredientLabel(row),
                  props.workflow(`labels.typeColor.${rowKind(row)}`),
                  owned(row) && ownedLabel(),
                  ...(props.showStock === false
                    ? []
                    : [
                        isCatalog(row) && !row.owned
                          ? stock(row)
                          : props.workflow("ui.liquids.stock") + ": " + stock(row)
                      ]),
                  strength(row)
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onClick={() => select(row)}
              >
                <span class="ingredient-picker-label">
                  <span class="ingredient-picker-name">{ingredientLabel(row)}</span>
                  <Show when={props.showStock !== false}>
                    <span class="ingredient-picker-stock">{" · " + stock(row)}</span>
                  </Show>
                  <Show when={strength(row)}>
                    {(value) => <small class="ingredient-picker-strength">{" · " + value()}</small>}
                  </Show>
                </span>
                <span class="ingredient-picker-type" style={typeColorStyle(rowKind(row))}>
                  {props.workflow(`labels.typeColor.${rowKind(row)}`)}
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={catalog()?.loading()}>
        <StatusMessage level="info" source="ingredient-picker-loading">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={!catalog()?.loading() && catalog()?.readError()}>
        {(code) => (
          <StatusMessage level="error" source="ingredient-picker-error">
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={!visibleRows().length && props.target && !catalog()?.loading() && !catalog()?.readError()}>
        <StatusMessage level="info" source="ingredient-picker-empty">
          {props.workflow("ui.search.noMatches")}
        </StatusMessage>
      </Show>
      <Show when={!props.target}>
        <StatusMessage level="info">{props.workflow("calculatorPickerInactive")}</StatusMessage>
      </Show>
    </section>
  );
}
