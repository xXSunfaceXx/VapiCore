import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from "solid-js";
import {
  AROMA_MAP_COMBINATION_LIMIT,
  aromaMapCombinationIdsSchema,
  type AromaMapChoices
} from "../../../shared/application/aroma-map-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { createScrollLoader } from "../../components/createScrollLoader";
import { createSelectBinding } from "../../components/createSelectBinding";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { messages, type Language } from "../../labels";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { stableRows } from "../../utils/stable-rows";
import type { AromaMapText } from "./text";
import "./aroma-map.css";

type Choice = AromaMapChoices["rows"][number];
const key = (ids: readonly string[]) => JSON.stringify([...ids].sort());

export function AromaMapCombination(props: {
  rows: AromaMapChoices["rows"];
  selectedIds: readonly string[];
  excludedIds: readonly string[];
  language: Language;
  text: AromaMapText;
  disabled?: boolean;
  onApply: (ids: string[]) => boolean;
  onDirty?: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = createSignal<string[]>([...untrack(() => props.selectedIds)]);
  const [baseline, setBaseline] = createSignal(key(untrack(() => props.selectedIds)));
  const [limitReached, setLimitReached] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [manufacturer, setManufacturer] = createSignal("");
  const [count, setCount] = createSignal(50);
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const choices = createMemo<Choice[]>((previous) =>
    stableRows(
      previous ?? [],
      props.rows.filter((row) => row.kind === "Flavor"),
      (row) => row.id
    )
  );
  const selected = createMemo(() => new Set(draft()));
  const excluded = createMemo(() => new Set(props.excludedIds));
  const choiceById = createMemo(() => new Map(choices().map((row) => [row.id, row])));
  const invalid = createMemo(() => draft().some((id) => excluded().has(id) || !choiceById().has(id)));
  const manufacturers = createMemo(() => {
    const language = props.language;
    return [...new Set(choices().map((row) => row.manufacturer))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, language));
  });
  const manufacturerRef = createSelectBinding(manufacturer, () => manufacturers());
  createEffect(
    on(
      () => key(props.selectedIds),
      (next) => {
        if (key(draft()) === baseline()) {
          setDraft([...props.selectedIds]);
          setBaseline(next);
        }
      }
    )
  );
  createEffect(() => props.onDirty?.(key(draft()) !== baseline()));
  onCleanup(() => props.onDirty?.(false));
  const remove = (id: string) => {
    if (!props.disabled) {
      setDraft((ids) => ids.filter((value) => value !== id));
      setLimitReached(false);
    }
  };
  const toggle = (row: Choice) => {
    if (props.disabled || excluded().has(row.id)) return;
    if (selected().has(row.id)) remove(row.id);
    else {
      const next = aromaMapCombinationIdsSchema.safeParse([...draft(), row.id]);
      if (!next.success) setLimitReached(true);
      else {
        setDraft(next.data);
        setLimitReached(false);
      }
    }
  };
  const columns = createMemo<TableColumn<Choice>[]>(() => [
    { id: "manufacturer", label: props.text("manufacturer"), weight: 25, value: (row) => row.manufacturer },
    {
      id: "name",
      label: props.text("flavor"),
      weight: 55,
      value: (row) => row.name,
      content: (row) => (
        <span classList={{ "aroma-combination-excluded": excluded().has(row.id) }}>
          {row.name}
          <Show when={excluded().has(row.id)}>
            <small class="aroma-combination-exclusion">{props.text("excluded")}</small>
          </Show>
        </span>
      )
    },
    {
      id: "selected",
      label: props.text("combinationSelected"),
      weight: 20,
      sortable: false,
      value: (row) => Number(selected().has(row.id)),
      content: (row) => (
        <input
          type="checkbox"
          role="switch"
          data-aroma-combination-choice={row.id}
          aria-label={`${props.text("combinationSelected")}: ${row.manufacturer} ${row.name}`.trim()}
          checked={selected().has(row.id)}
          disabled={props.disabled || excluded().has(row.id)}
          onChange={(event) => {
            toggle(row);
            event.currentTarget.checked = selected().has(row.id);
          }}
        />
      )
    }
  ]);
  const rows = createMemo(() => {
    const needle = query().trim().toLocaleLowerCase(props.language);
    const matching = choices().filter(
      (row) =>
        (!manufacturer() || row.manufacturer === manufacturer()) &&
        `${row.manufacturer} ${row.name}`.toLocaleLowerCase(props.language).includes(needle)
    );
    return sortTableRows(matching, columns(), layout().sort, props.language);
  });
  const reset = () => JSON.stringify([query(), manufacturer(), layout().sort]);
  createEffect(on(reset, () => setCount(50)));
  const scrollRef = createScrollLoader({
    ready: () => count() < rows().length,
    version: () => [count(), rows()],
    reset,
    load: () => setCount((value) => Math.min(value + 50, rows().length))
  });
  return (
    <section class="aroma-map-combination" data-aroma-combination-drawer>
      <div class="aroma-combination-filters">
        <label class="search-field">
          <Icon name="search" />
          <input
            type="search"
            name="aroma-combination-search"
            maxLength={200}
            aria-label={props.text("exclusionsSearch")}
            placeholder={props.text("exclusionsSearch")}
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <select
          ref={manufacturerRef}
          name="aroma-combination-manufacturer"
          aria-label={props.text("manufacturer")}
          onChange={(event) => setManufacturer(event.currentTarget.value)}
        >
          <option value="">{props.text("all")}</option>
          <For each={manufacturers()}>{(name) => <option value={name}>{name}</option>}</For>
        </select>
      </div>
      <Show when={draft().length}>
        <div class="aroma-combination-selected" aria-label={props.text("combinationSelected")}>
          <For each={draft()}>
            {(id) => {
              const row = () => choiceById().get(id);
              return (
                <button
                  type="button"
                  data-aroma-combination-remove={id}
                  disabled={props.disabled}
                  title={props.text("combinationRemove")}
                  aria-label={`${props.text("combinationRemove")}: ${row()?.name ?? id}`}
                  onClick={() => remove(id)}
                >
                  <span>
                    {row()?.manufacturer ? row()!.manufacturer + " · " : ""}
                    {row()?.name ?? id}
                  </span>
                  <Icon name="close" />
                </button>
              );
            }}
          </For>
        </div>
      </Show>
      <DataTable
        label={props.text("combination")}
        rows={rows().slice(0, count())}
        columns={columns()}
        rowId={(row) => row.id}
        language={props.language}
        text={(key) => messages[props.language][key]}
        layout={layout()}
        onLayout={setLayout}
        onSort={(sort) => setLayout((value) => ({ ...value, sort }))}
        onRowActivate={toggle}
        scrollRef={scrollRef}
        emptyText={props.text("empty")}
      />
      <Show when={invalid()}>
        <p class="aroma-combination-invalid" role="status">
          {props.text("combinationInvalid")}
        </p>
      </Show>
      <Show when={limitReached()}>
        <StatusMessage source="aroma-combination-limit" level="warning">
          {props.text("combinationLimit", { count: String(AROMA_MAP_COMBINATION_LIMIT) })}
        </StatusMessage>
      </Show>
      <div class="aroma-combination-actions">
        <button
          type="button"
          data-aroma-combination-apply
          disabled={props.disabled || invalid()}
          onClick={() => {
            if (!props.disabled && !invalid() && props.onApply([...draft()].sort())) {
              setBaseline(key(draft()));
            }
          }}
        >
          {props.text("combinationApply")}
        </button>
      </div>
    </section>
  );
}
