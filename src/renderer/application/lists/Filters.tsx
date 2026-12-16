import { StorageOptions, storageOptionLabel, type StorageChoice } from "../storage/StorageOptions";
import "./filters.css";
import { CategorySelect } from "../../components/CategorySelect";
import type { CategoryRecord } from "../../../shared/category-catalog";
import { categoryLabel } from "../categories";
import { messages, type Language } from "../../labels";
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import type { RatingFilterValue } from "../../../shared/application/list-state-contract";
import type { WorkflowText } from "../text";
import { starFilterLabel } from "./filters";
import { createSelectBinding } from "../../components/createSelectBinding";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import { StarIcons } from "../../components/StarIcon";

export function ManufacturerFilter(props: {
  value: string;
  onChange: (value: string) => void;
  manufacturers: readonly string[];
  text: WorkflowText;
  disabled?: boolean;
  label?: string;
  allLabel?: string;
}) {
  const selection = createSelectBinding(
    () => props.value,
    () => props.manufacturers
  );
  return (
    <select
      ref={selection}
      class="manufacturer-filter"
      aria-label={props.label ?? props.text("labels.stashColumns.manufacturer")}
      title={props.value || undefined}
      disabled={props.disabled}
      value={props.value}
      onChange={(event) => props.onChange(event.currentTarget.value)}
    >
      <option value="">
        {props.allLabel ?? props.text("labels.stashColumns.manufacturer") + ": " + props.text("all")}
      </option>
      <Show when={props.value && !props.manufacturers.includes(props.value)}>
        <option>{props.value}</option>
      </Show>
      <For each={props.manufacturers}>{(value) => <option>{value}</option>}</For>
    </select>
  );
}

export function RatingFilter(props: {
  value: RatingFilterValue;
  onChange: (value: RatingFilterValue) => void;
  text: WorkflowText;
  mount: () => HTMLElement;
  label?: string;
  disabled?: boolean;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const label = () => props.label ?? props.text("labels.stashColumns.rating");
  const optionLabel = (value: RatingFilterValue) =>
    value
      ? `${label()}: ${starFilterLabel(value === "zero" ? 0 : Number(value))}`
      : props.text("ui.filter.starsAll");
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  const choose = (value: RatingFilterValue) => {
    if (!props.disabled) props.onChange(value);
    close(true);
  };
  const expand = () => {
    if (props.disabled) return;
    setOpen(true);
    queueMicrotask(() =>
      document
        .getElementById(id)
        ?.querySelector<HTMLElement>('[aria-selected="true"]')
        ?.focus({ preventScroll: true })
    );
  };
  createEffect(() => {
    if (props.disabled) close();
  });
  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="rating-filter-trigger"
        disabled={props.disabled}
        data-rating-filter
        data-value={props.value}
        aria-label={label()}
        aria-description={optionLabel(props.value)}
        title={optionLabel(props.value)}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        onClick={() => (open() ? close() : expand())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            expand();
          }
        }}
      >
        <Show
          when={props.value}
          fallback={<span class="rating-filter-label">{props.text("ui.filter.starsAll")}</span>}
        >
          <StarIcons value={props.value === "zero" ? 0 : Number(props.value)} />
        </Show>
        <span class="dropdown-indicator" aria-hidden="true" />
      </button>
      <Show when={open()}>
        <AnchoredMenu
          id={id}
          label={label()}
          class="rating-filter-menu"
          trigger={trigger}
          mount={props.mount}
          matchWidth
          minWidth={150}
          optionSelector='[role="option"]'
          onClose={close}
        >
          <div role="listbox" aria-label={label()}>
            <For each={["", "zero", "1", "2", "3", "4", "5"] as const}>
              {(value) => (
                <button
                  type="button"
                  role="option"
                  data-value={value}
                  aria-label={optionLabel(value)}
                  aria-selected={props.value === value}
                  onClick={() => choose(value)}
                >
                  <Show when={value} fallback={props.text("ui.filter.starsAll")}>
                    <StarIcons value={value === "zero" ? 0 : Number(value)} />
                  </Show>
                </button>
              )}
            </For>
          </div>
        </AnchoredMenu>
      </Show>
    </>
  );
}
export function StorageFilter(props: {
  value: string;
  onChange: (value: string) => void;
  containers: readonly StorageChoice[];
  text: WorkflowText;
}) {
  const selection = createSelectBinding(
    () => props.value,
    () => props.containers
  );
  const selectedLabel = createMemo(() => {
    if (!props.value) return props.text("ui.filter.storageAll");
    if (props.value === "__none__") return props.text("ui.filter.storageNone");
    const entry = props.containers.find((entry) => entry.id === props.value);
    return entry ? storageOptionLabel(entry) : props.text("ui.filter.storageMissing");
  });
  return (
    <select
      ref={selection}
      class="storage-filter"
      aria-label={props.text("labels.stashColumns.storage")}
      title={selectedLabel()}
      value={props.value}
      onChange={(event) => props.onChange(event.currentTarget.value)}
    >
      <option value="">{props.text("ui.filter.storageAll")}</option>
      <option value="__none__">{props.text("ui.filter.storageNone")}</option>
      <Show
        when={
          props.value &&
          props.value !== "__none__" &&
          !props.containers.some((entry) => entry.id === props.value)
        }
      >
        <option value={props.value}>{props.text("ui.filter.storageMissing")}</option>
      </Show>
      <StorageOptions containers={props.containers} />
    </select>
  );
}
export function TagFilter(props: {
  value: string;
  onChange: (value: string) => void;
  tags: readonly string[];
  text: WorkflowText;
}) {
  const selection = createSelectBinding(
    () => props.value,
    () => props.tags
  );
  return (
    <select
      ref={selection}
      class="tag-filter"
      aria-label={props.text("ui.recipe.tagsLabel")}
      title={props.value || undefined}
      value={props.value}
      onChange={(event) => props.onChange(event.currentTarget.value)}
    >
      <option value="">{props.text("ui.filter.tagsAll")}</option>
      <Show when={props.value && !props.tags.includes(props.value)}>
        <option>{props.value}</option>
      </Show>
      <For each={props.tags}>{(tag) => <option>{tag}</option>}</For>
    </select>
  );
}

export function CategoryFilter(props: {
  value: readonly string[];
  onChange: (value: string[]) => void;
  categories: readonly CategoryRecord[];
  language: Language;
  mount: () => HTMLElement;
  text: WorkflowText;
}) {
  const options = createMemo(() => {
    const known = new Set(props.categories.map((entry) => entry.id));
    const missing = props.value.filter((id) => !known.has(id));
    if (!missing.length) return props.categories;
    return [
      ...props.categories,
      ...missing.map((id) => ({
        id,
        label: `${props.text("ui.filter.categoryMissing")} (${id})`,
        iconFile: "",
        builtIn: false,
        customLabel: true
      }))
    ];
  });
  return (
    <div class="list-category-filter">
      <CategorySelect
        compact
        optionAlignment="left"
        maxSelected={512}
        categories={options()}
        selected={props.value}
        label={props.text("ui.recipe.categoryLabel")}
        placeholder={props.text("ui.filter.categoriesAll")}
        searchLabel={messages[props.language].search}
        emptyLabel={messages[props.language].empty}
        categoryLabel={(category) => categoryLabel(category, props.language)}
        mount={props.mount}
        onChange={props.onChange}
      />
    </div>
  );
}
