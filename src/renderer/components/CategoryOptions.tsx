import { For, Show } from "solid-js";
import type { CategoryRecord } from "../../shared/category-catalog";
import { useCategoryIcon } from "./CategoryImages";

export type CategoryOptionsProps = {
  categories: readonly CategoryRecord[];
  selected: readonly string[];
  emptyLabel: string;
  categoryLabel: (category: CategoryRecord) => string;
  disabled?: boolean;
  maxSelected?: number;
  onChange: (selected: string[]) => void;
};

/** Shared category rows for anchored menus and permanently visible filter lists. */
export function CategoryOptions(props: CategoryOptionsProps) {
  const iconSource = useCategoryIcon();
  return (
    <For each={props.categories} fallback={<p class="category-select-empty">{props.emptyLabel}</p>}>
      {(category) => (
        <label
          class="category-select-option"
          title={props.categoryLabel(category)}
          onMouseDown={(event) => {
            if (event.button !== 0 || event.target instanceof HTMLInputElement) return;
            const input = event.currentTarget.querySelector("input");
            if (!input || input.disabled) return;
            event.preventDefault();
            input.focus({ preventScroll: true });
          }}
        >
          <input
            type="checkbox"
            data-category-id={category.id}
            checked={props.selected.includes(category.id)}
            disabled={
              props.disabled ||
              (!props.selected.includes(category.id) &&
                props.selected.length >= (props.maxSelected ?? Infinity))
            }
            onChange={(event) => {
              const selected = new Set(props.selected);
              if (event.currentTarget.checked) selected.add(category.id);
              else selected.delete(category.id);
              props.onChange([...selected]);
            }}
          />
          <Show when={iconSource(category)}>
            {(source) => <img class="category-icon" src={source()} alt="" />}
          </Show>
          <span>{props.categoryLabel(category)}</span>
        </label>
      )}
    </For>
  );
}
