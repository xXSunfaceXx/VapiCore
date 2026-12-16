import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import {
  AROMA_MAP_EXCLUDED_LIMIT,
  aromaMapExcludedIdsSchema,
  type AromaMapChoices
} from "../../../shared/application/aroma-map-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { createScrollLoader } from "../../components/createScrollLoader";
import { Icon } from "../../components/Icon";
import { messages, type Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { stableRows } from "../../utils/stable-rows";
import { workflowText } from "../text";
import type { AromaMapText } from "./text";
import "./aroma-map.css";

type Choice = AromaMapChoices["rows"][number];

export function AromaMapExclusions(props: {
  rows: Choice[];
  excludedIds: readonly string[];
  language: Language;
  text: AromaMapText;
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = createSignal("");
  const [count, setCount] = createSignal(50);
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const [limitReached, setLimitReached] = createSignal(false);
  const choices = createMemo<Choice[]>((previous) => stableRows(previous ?? [], props.rows, (row) => row.id));
  const excluded = createMemo(() => new Set(props.excludedIds));
  const applyExclusions = (next: string[]) => {
    if (props.disabled) return;
    const parsed = aromaMapExcludedIdsSchema.safeParse(next);
    if (!parsed.success) {
      setLimitReached(true);
      return;
    }
    setLimitReached(false);
    if (parsed.data.length === props.excludedIds.length && parsed.data.every((id) => excluded().has(id)))
      return;
    props.onChange(parsed.data);
  };
  const toggle = (row: Choice) =>
    applyExclusions(
      excluded().has(row.id)
        ? props.excludedIds.filter((id) => id !== row.id)
        : [...props.excludedIds, row.id]
    );
  const columns = createMemo<TableColumn<Choice>[]>(() => [
    {
      id: "manufacturer",
      label: workflowText(props.language)("labels.stashColumns.manufacturer"),
      weight: 25,
      value: (row) => row.manufacturer
    },
    {
      id: "name",
      label: workflowText(props.language)("labels.stashColumns.name"),
      weight: 55,
      value: (row) => row.name
    },
    {
      id: "excluded",
      label: props.text("excluded"),
      weight: 20,
      value: (row) => Number(excluded().has(row.id)),
      content: (row) => (
        <input
          type="checkbox"
          role="switch"
          data-aroma-excluded={row.id}
          aria-label={`${props.text("excluded")}: ${row.manufacturer} ${row.name}`.trim()}
          checked={excluded().has(row.id)}
          disabled={props.disabled}
          onChange={(event) => {
            toggle(row);
            event.currentTarget.checked = excluded().has(row.id);
          }}
        />
      )
    }
  ]);
  const rows = createMemo(() => {
    const needle = query().trim().toLocaleLowerCase(props.language);
    const matching = choices().filter((row) =>
      `${row.manufacturer} ${row.name}`.toLocaleLowerCase(props.language).includes(needle)
    );
    return sortTableRows(matching, columns(), layout().sort, props.language);
  });
  const reset = () => JSON.stringify([query(), layout().sort]);
  createEffect(on(reset, () => setCount(50)));
  const scrollRef = createScrollLoader({
    ready: () => count() < rows().length,
    version: () => [count(), rows()],
    reset,
    load: () => setCount((value) => Math.min(value + 50, rows().length))
  });
  return (
    <section class="aroma-map-exclusions">
      <label class="search-field">
        <Icon name="search" />
        <input
          type="search"
          name="aroma-exclusions-search"
          maxLength={200}
          aria-label={props.text("exclusionsSearch")}
          placeholder={props.text("exclusionsSearch")}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <div class="aroma-map-exclusion-actions">
        <button
          type="button"
          data-aroma-enable-all
          disabled={props.disabled || props.excludedIds.length === 0}
          onClick={() => applyExclusions([])}
        >
          {props.text("enableAll")}
        </button>
        <button
          type="button"
          data-aroma-disable-all
          disabled={props.disabled || !choices().length || choices().every((row) => excluded().has(row.id))}
          onClick={() =>
            applyExclusions([...new Set([...props.excludedIds, ...choices().map((row) => row.id)])])
          }
        >
          {props.text("disableAll")}
        </button>
      </div>
      <DataTable
        label={props.text("exclusions")}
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
      <Show when={limitReached()}>
        <StatusMessage source="aroma-map-exclusions-limit" level="warning">
          {props.text("exclusionsLimit", { count: String(AROMA_MAP_EXCLUDED_LIMIT) })}
        </StatusMessage>
      </Show>
    </section>
  );
}
