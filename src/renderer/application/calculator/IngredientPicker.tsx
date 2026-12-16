import { createScrollLoader } from "../../components/createScrollLoader";
import { createSelectBinding } from "../../components/createSelectBinding";
import { formatDecimal } from "../../format-number";
import { batch, createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import type { IngredientRow } from "../../../shared/types";
import { StatusMessage } from "../../status/Status";
import type { LabelKey, Language } from "../../labels";
import type { WorkflowText } from "../text";
import { ingredientMatchesSearchQuery } from "./ingredient-search";
import { normalizeManufacturerFilterKey, normalizeManufacturerLabel } from "./manufacturer";
import {
  ingredientKindsFor,
  nicotineStrengthLabel,
  type IngredientChoice,
  type IngredientSelectionMode,
  type IngredientSelectionTarget
} from "./ingredient-selection";
import { typeColorStyle } from "../colors/presentation";

export function IngredientPicker<Row extends IngredientChoice>(props: {
  rows: readonly Row[];
  target: IngredientSelectionTarget | undefined;
  allowedKinds?: readonly IngredientRow["kind"][];
  mode?: IngredientSelectionMode;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onSelect: (ingredient: Row | null) => void;
  showStock?: boolean;
  showNicotineStrength?: boolean;
  allowUnknownManufacturer?: boolean;
  disabled: boolean;
}) {
  const [search, setSearch] = createSignal("");
  const [visibleCount, setVisibleCount] = createSignal(50);
  const [manufacturer, setManufacturer] = createSignal("");
  const [kind, setKind] = createSignal<IngredientRow["kind"] | "">("");
  let list!: HTMLUListElement;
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
  const kindSelection = createSelectBinding(kind, () => kinds());
  const candidates = createMemo(() =>
    props.rows.filter(
      (ingredient) =>
        kinds().includes(ingredient.kind) &&
        ingredient.name.trim() &&
        (props.allowUnknownManufacturer || ingredient.manufacturer.trim())
    )
  );
  const manufacturers = createMemo(() => {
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
  const filtered = createMemo(() =>
    candidates().filter(
      (ingredient) =>
        (!kind() || ingredient.kind === kind()) &&
        (!manufacturer() || normalizeManufacturerFilterKey(ingredient.manufacturer) === manufacturer()) &&
        ingredientMatchesSearchQuery(ingredient, search())
    )
  );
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
  const rows = createMemo(() => {
    const collator = new Intl.Collator(props.language, { numeric: true, sensitivity: "base" });
    return [...filtered()].sort(
      (first, second) =>
        collator.compare(first.name, second.name) || collator.compare(first.manufacturer, second.manufacturer)
    );
  });
  createEffect(() => {
    search();
    manufacturer();
    kind();
    targetKind();
    list.scrollTop = 0;
  });
  const scrollRef = createScrollLoader({
    ready: () => visibleCount() < rows().length,
    version: visibleCount,
    reset: () => JSON.stringify([search(), manufacturer(), kind(), targetIdentity()]),
    load: () => setVisibleCount((value) => Math.min(value + 50, rows().length))
  });
  createEffect(
    on(
      () => [search(), manufacturer(), kind(), targetIdentity()],
      () => setVisibleCount(50)
    )
  );
  const label = (row: Row) =>
    (row.manufacturer ? normalizeManufacturerLabel(row.manufacturer) + " - " : "") + row.name;
  const stock = (row: Row) => formatDecimal(row.stock_ml ?? 0, props.language) + " ml";
  const strength = (row: Row) => props.showNicotineStrength && nicotineStrengthLabel(row, props.language);
  return (
    <section class="calculator-ingredient-picker">
      <div class="ingredient-picker-tools">
        <input
          type="search"
          maxlength={500}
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
          value={kind()}
          disabled={disabled() || kinds().length === 1}
          onChange={(event) => setKind(event.currentTarget.value as IngredientRow["kind"] | "")}
        >
          <Show when={kinds().length !== 1}>
            <option value="">{props.workflow("all")}</option>
          </Show>
          <For each={kinds()}>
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
      </div>
      <button
        type="button"
        class="ingredient-picker-clear"
        disabled={disabled() || !props.target?.ingredientId}
        onClick={() => {
          if (!disabled()) props.onSelect(null);
        }}
      >
        {props.workflow("ui.bulkEdit.clearSelection")}
      </button>
      <ul
        ref={(element) => {
          list = element;
          scrollRef(element);
        }}
        class="ingredient-picker-list"
        aria-label={props.text("ingredients")}
      >
        <For each={rows().slice(0, visibleCount())}>
          {(row) => (
            <li>
              <button
                type="button"
                class="ingredient-picker-option"
                data-ingredient-id={row.id}
                disabled={disabled()}
                aria-pressed={props.target?.ingredientId === row.id}
                title={[
                  label(row),
                  props.workflow(`labels.typeColor.${row.kind}`),
                  ...(props.showStock === false
                    ? []
                    : [props.workflow("ui.liquids.stock") + ": " + stock(row)]),
                  strength(row)
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onClick={() => {
                  if (!disabled()) props.onSelect(row);
                }}
              >
                <span class="ingredient-picker-label">
                  <span class="ingredient-picker-name">{label(row)}</span>
                  <Show when={props.showStock !== false}>
                    <span class="ingredient-picker-stock">{" · " + stock(row)}</span>
                  </Show>
                  <Show when={strength(row)}>
                    {(value) => <small class="ingredient-picker-strength">{" · " + value()}</small>}
                  </Show>
                </span>
                <span class="ingredient-picker-type" style={typeColorStyle(row.kind)}>
                  {props.workflow(`labels.typeColor.${row.kind}`)}
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={!rows().length && props.target}>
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
