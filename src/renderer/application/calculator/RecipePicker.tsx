import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import { createScrollLoader } from "../../components/createScrollLoader";
import type { RecipeRow } from "../../../shared/types";
import { StatusMessage } from "../../status/Status";
import type { WorkflowText } from "../text";

export function RecipePicker(props: {
  rows: readonly RecipeRow[];
  selectedId: string | undefined;
  language: string;
  workflow: WorkflowText;
  disabled: boolean;
  loading?: boolean;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = createSignal("");
  const [visibleCount, setVisibleCount] = createSignal(50);
  const language = createMemo(() => props.language);
  const sorted = createMemo(() => {
    const collator = new Intl.Collator(language(), { numeric: true, sensitivity: "base" });
    return props.rows
      .filter((row) => Number(row.is_premix ?? 0) !== 1)
      .sort((first, second) => collator.compare(first.name, second.name));
  });
  const rows = createMemo(() => {
    const search = query().trim().toLowerCase();
    return sorted().filter(
      (row) =>
        !search || row.name.toLowerCase().includes(search) || row.tags_csv?.toLowerCase().includes(search)
    );
  });
  const scrollRef = createScrollLoader({
    ready: () => visibleCount() < rows().length,
    version: visibleCount,
    reset: rows,
    load: () => setVisibleCount((value) => Math.min(value + 50, rows().length))
  });
  createEffect(on(rows, () => setVisibleCount(50)));
  return (
    <section
      class="calculator-recipe-picker"
      aria-busy={props.loading}
      aria-label={props.workflow("ui.actions.searchRecipe")}
    >
      <input
        type="search"
        maxLength={500}
        aria-label={props.workflow("calculatorRecipeSearchPlaceholder")}
        placeholder={props.workflow("calculatorRecipeSearchPlaceholder")}
        value={query()}
        onInput={(event) => setQuery(event.currentTarget.value)}
      />
      <ul ref={scrollRef} class="recipe-picker-list" aria-label={props.workflow("ui.actions.searchRecipe")}>
        <For each={rows().slice(0, visibleCount())}>
          {(row) => (
            <li>
              <button
                type="button"
                class="recipe-picker-option"
                disabled={props.disabled}
                aria-pressed={props.selectedId === row.id}
                title={row.name || props.workflow("ui.recipe.unnamed")}
                onClick={() => {
                  if (!props.disabled) props.onSelect(row.id);
                }}
              >
                {row.name || props.workflow("ui.recipe.unnamed")}
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={!rows().length}>
        <StatusMessage level="info" source="recipe-picker-empty" active={props.loading}>
          {props.workflow(props.loading ? "ui.common.loading" : "ui.search.noMatches")}
        </StatusMessage>
      </Show>
    </section>
  );
}
