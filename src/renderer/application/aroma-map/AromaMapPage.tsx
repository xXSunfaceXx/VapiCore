import { createEffect, createMemo, createSignal, on, Show, untrack } from "solid-js";
import { messages, type Language } from "../../labels";
import { CategorySelect } from "../../components/CategorySelect";
import { StatusMessage } from "../../status/Status";
import { RatingFilter } from "../lists/Filters.tsx";
import type { WorkflowText } from "../text";
import { AromaGraph, type GraphControls } from "./AromaGraph";
import { AromaMapBases } from "./AromaMapBases";
import { AromaTable } from "./AromaTable";
import { formatDecimal } from "../../format-number";
import { IngredientDropdown } from "../calculator/IngredientDropdown";
import { Icon } from "../../components/Icon";
import { NumericInput } from "../../components/NumericInput";
import type { AromaMapStore } from "./store";
import type { AromaMapText } from "./text";
import "./aroma-map.css";

export function AromaMapPage(props: {
  store: AromaMapStore;
  language: Language;
  text: AromaMapText;
  workflow: WorkflowText;
  blocked: boolean;
  mount: () => HTMLElement;
  onPick: (ids: string[]) => void;
  onCategories: () => void;
  onExclusions: () => void;
  onCombination: () => void;
}) {
  let controls: GraphControls | null = null;
  const data = () => props.store.ready();
  const selected = () => props.store.selection();
  const choices = createMemo(() => {
    const excluded = new Set(selected().excludedIds);
    return [
      ...(props.store.choices()?.rows ?? []),
      ...(data()?.nodes.filter((node) => node.kind !== "Flavor") ?? []),
      ...(props.store.readyTable()?.rows.filter((node) => node.kind !== "Flavor") ?? []),
      ...(props.store.readyTable()?.focus && props.store.readyTable()!.focus!.kind !== "Flavor"
        ? [props.store.readyTable()!.focus!]
        : [])
    ].filter((node) => !excluded.has(node.id));
  });
  const disabled = () => props.blocked || props.store.result()?.status === "disabled";
  const counts = createMemo(() => {
    const count = (value: number) => formatDecimal(value, props.language, 0);
    const table = props.store.readyTable();
    if (props.store.view() === "table")
      return props.text("displayedCounts", {
        recipes: count(table?.totalRecipes ?? 0),
        flavors: count(table?.totalFlavors ?? 0)
      });
    const graph = data();
    const recipes = graph?.displayedRecipes ?? 0;
    const flavors =
      graph?.displayedFlavors ?? graph?.nodes.filter((node) => node.kind === "Flavor").length ?? 0;
    return props.text("displayedCounts", {
      recipes: count(recipes),
      flavors: count(flavors)
    });
  });
  const [minimumDraft, setMinimumDraft] = createSignal(String(untrack(selected).minSharedRecipes));
  let minimumEditing = false,
    minimumStale = false;
  createEffect(
    on(
      () => selected().minSharedRecipes,
      (value, previous) => {
        if (!minimumEditing) setMinimumDraft(String(value));
        else if (previous !== undefined && previous !== value) minimumStale = true;
      }
    )
  );
  const tags = createMemo(() =>
    (props.store.choices()?.tags ?? []).map((tag) => ({
      id: tag,
      label: tag,
      iconFile: "",
      builtIn: false,
      customLabel: true
    }))
  );
  const pick = (ids: string[]) => {
    if (!disabled()) props.onPick(ids);
  };
  return (
    <section class="aroma-map-page" aria-label={props.text("title")}>
      <div class="aroma-map-header">
        <div class="aroma-map-heading">
          <div class="aroma-map-view" role="group" aria-label={props.text("view")}>
            <button
              type="button"
              data-aroma-view="graph"
              aria-pressed={props.store.view() === "graph"}
              disabled={disabled()}
              onClick={() => props.store.changeView("graph")}
            >
              {props.text("graphView")}
            </button>
            <button
              type="button"
              data-aroma-view="circle"
              aria-pressed={props.store.view() === "circle"}
              disabled={disabled()}
              onClick={() => props.store.changeView("circle")}
            >
              {props.text("circleView")}
            </button>
            <button
              type="button"
              data-aroma-view="table"
              aria-pressed={props.store.view() === "table"}
              disabled={disabled()}
              onClick={() => props.store.changeView("table")}
            >
              {props.text("tableView")}
            </button>
          </div>
          <span class="aroma-map-counts" data-aroma-counts>
            {counts()}
          </span>
        </div>
        <p class="aroma-map-view-hint">
          {props.text(props.store.view() === "table" ? "tableHint" : "graphResourceHint")}
        </p>
        <Show when={props.store.loading() && !data() && !props.store.readyTable()}>
          <StatusMessage source="aroma-map-loading" active level="info">
            {props.text("loading")}
          </StatusMessage>
        </Show>
        <Show when={props.store.confirmation()}>
          <StatusMessage
            decision
            source="aroma-map-confirmation"
            level="warning"
            actions={[
              { id: "confirm", label: props.text("loadAnyway"), run: props.store.confirm },
              { id: "cancel", label: props.text("cancel"), run: props.store.cancel }
            ]}
          >
            {props.text("largeWarning")}
          </StatusMessage>
        </Show>
        <Show when={props.store.error()}>
          <StatusMessage
            source="aroma-map-error"
            level="error"
            actions={[{ id: "retry", label: props.text("retry"), run: props.store.refresh }]}
          >
            {props.text("failed")}
          </StatusMessage>
        </Show>
        <Show when={props.store.result()?.status === "disabled"}>
          <p>{props.text("disabled")}</p>
        </Show>
        <div class="aroma-map-filters" inert={disabled()}>
          <div class="aroma-map-search">
            <span>{props.text("search")}</span>
            <IngredientDropdown
              rows={choices()}
              target={{
                id: "aroma-map-search",
                ingredientId: selected().focusId ?? "",
                name: props.text("search"),
                kind: "Flavor",
                base: undefined
              }}
              label={props.text("search")}
              language={props.language}
              text={(key) => messages[props.language][key]}
              workflow={props.workflow}
              mount={props.mount}
              disabled={disabled()}
              invalid={false}
              showStock={false}
              allowUnknownManufacturer
              menuMinWidth={440}
              preferAbove={false}
              onSelect={(row) => {
                if (row) props.store.openIngredient(row.id);
                else props.store.clear();
              }}
            />
          </div>
          <label
            class="aroma-map-shared-recipes"
            title={props.text(
              selected().combinationIds.length ? "combinationMinimumHint" : "minSharedRecipesHint"
            )}
          >
            <span>{props.text("minSharedRecipes")}</span>
            <NumericInput
              name="aroma-min-shared-recipes"
              type="number"
              min={0}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              value={minimumDraft()}
              disabled={disabled()}
              onFocus={() => {
                minimumEditing = true;
                minimumStale = false;
              }}
              onBlur={(event) => {
                const field = event.currentTarget;
                const value = field.value === "" ? 0 : field.valueAsNumber;
                if (
                  !disabled() &&
                  !minimumStale &&
                  !field.validity.badInput &&
                  Number.isSafeInteger(value) &&
                  value >= 0 &&
                  value !== selected().minSharedRecipes
                )
                  props.store.change({ minSharedRecipes: value });
                minimumEditing = false;
                minimumStale = false;
                const committed = String(selected().minSharedRecipes);
                setMinimumDraft(committed);
                field.value = committed;
              }}
              onInput={(event) => {
                setMinimumDraft(event.currentTarget.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  const committed = String(selected().minSharedRecipes);
                  setMinimumDraft(committed);
                  event.currentTarget.value = committed;
                  minimumStale = false;
                }
              }}
            />
          </label>
          <div class="aroma-map-rating">
            <span>{props.text("rating")}</span>
            <RatingFilter
              value={selected().recipeRating}
              onChange={(recipeRating) => props.store.change({ recipeRating })}
              label={props.text("rating")}
              text={props.workflow}
              disabled={disabled()}
              mount={props.mount}
            />
          </div>
          <div class="aroma-map-category" data-aroma-category-filter="tags">
            <CategorySelect
              categories={tags()}
              selected={selected().tags}
              label={props.text("tags")}
              maxSelected={100}
              placeholder={props.text("all")}
              searchLabel={props.text("tags")}
              emptyLabel={messages[props.language].empty}
              categoryLabel={(tag) => tag.label}
              onChange={(tags) => props.store.change({ tags })}
              disabled={disabled()}
              mount={props.mount}
              optionAlignment="left"
            />
          </div>
          <AromaMapBases
            selection={selected()}
            label={props.text("bases")}
            text={props.workflow}
            disabled={disabled()}
            mount={props.mount}
            onChange={props.store.change}
          />
          <button type="button" data-aroma-all disabled={disabled()} onClick={() => props.store.showAll()}>
            {props.text("all")}
          </button>
          <button
            type="button"
            data-aroma-combination
            aria-pressed={selected().combinationIds.length > 0}
            disabled={disabled()}
            onClick={() => props.onCombination()}
          >
            {props.text("combination")}
            <Show when={selected().combinationIds.length}>
              <span class="aroma-combination-count">{selected().combinationIds.length}</span>
            </Show>
          </button>
          <button
            type="button"
            data-aroma-categories
            aria-haspopup="dialog"
            aria-pressed={selected().recipeCategories.length > 0 || selected().categories.length > 0}
            disabled={disabled()}
            onClick={() => props.onCategories()}
          >
            {props.text("category")}
          </button>
          <button
            type="button"
            data-aroma-exclusions
            class="icon-button"
            title={props.text("exclusions")}
            aria-label={props.text("exclusions")}
            disabled={disabled()}
            onClick={() => props.onExclusions()}
          >
            <svg
              class="aroma-map-exclusions-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 4h18l-7 8v7l-4 2v-9z" />
            </svg>
          </button>
        </div>
        <Show when={props.store.choices()?.tagsLimited}>
          <StatusMessage source="aroma-map-tags-limit" level="info">
            {props.text("tagsLimited")}
          </StatusMessage>
        </Show>
      </div>
      <Show
        when={props.store.view() !== "table" && props.store.view()}
        keyed
        fallback={
          <AromaTable
            store={props.store}
            text={props.text}
            language={props.language}
            disabled={disabled()}
            mount={props.mount}
            onPick={pick}
          />
        }
      >
        {(graphView) => (
          <div
            class="aroma-map-frame"
            inert={disabled()}
            hidden={props.store.result()?.status === "disabled"}
          >
            <AromaGraph
              data={data()}
              store={props.store}
              mode={graphView === "circle" ? "circle" : "sphere"}
              label={props.text(graphView === "circle" ? "circleMapLabel" : "mapLabel")}
              text={props.text}
              onPick={pick}
              onControls={(value) => {
                controls = value;
              }}
            />
            <div class="aroma-map-tools">
              <button
                type="button"
                class="icon-button"
                data-aroma-reset
                title={props.text("resetView")}
                aria-label={props.text("resetView")}
                onClick={() => controls?.reset()}
              >
                <Icon name="reset" />
              </button>
              <button
                type="button"
                title={props.text("zoomIn")}
                aria-label={props.text("zoomIn")}
                onClick={() => controls?.zoom(1.3)}
              >
                +
              </button>
              <button
                type="button"
                title={props.text("zoomOut")}
                aria-label={props.text("zoomOut")}
                onClick={() => controls?.zoom(1 / 1.3)}
              >
                −
              </button>
              <button type="button" onClick={() => controls?.fit()}>
                {props.text("fit")}
              </button>
              <Show when={props.store.focusIds().length || selected().selectedIds.length}>
                <button
                  type="button"
                  onClick={() => {
                    props.store.clear();
                  }}
                >
                  {props.text("overview")}
                </button>
              </Show>
            </div>
            <Show when={!data() && !props.store.loading()}>
              <p class="aroma-map-empty">{props.text("chooseAroma")}</p>
            </Show>
            <Show when={data() && !data()!.nodes.length}>
              <p class="aroma-map-empty">
                {props.text(data()!.selection.combinationIds.length ? "combinationEmpty" : "empty")}
              </p>
            </Show>
          </div>
        )}
      </Show>
    </section>
  );
}
