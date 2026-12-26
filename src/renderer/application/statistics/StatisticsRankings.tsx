import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import type { ReadyStatistics } from "../../../shared/application/statistics-contract";
import type { StatisticsAnalysis } from "../../../shared/application/statistics-analysis-contract";
import { statisticsBucketLabel } from "../../../shared/statistics-date-range";
import { DataTable } from "../../components/DataTable";
import { createSelectBinding } from "../../components/createSelectBinding";
import { TablePagination } from "../../components/TablePagination";
import { IngredientDropdown } from "../calculator/IngredientDropdown";
import type { IngredientChoice } from "../calculator/ingredient-selection";
import type { WorkflowText } from "../text";
import { messages, type Language } from "../../labels";
import { StatisticsChart } from "./StatisticsChart";
import { statisticsCostLabel } from "./StatisticsOverview";
import type { StatisticsText } from "./text";
import { statisticsCalendar } from "./calendar";
import { StatisticsSection } from "./StatisticsSection";

const rankLimits = [10, 50, 100] as const;
function RankingLimit(props: {
  value: number;
  onChange: (value: number) => void;
  text: StatisticsText;
  disabled: boolean;
}) {
  const binding = createSelectBinding(
    () => String(props.value),
    () => rankLimits
  );
  return (
    <select
      ref={binding}
      aria-label={props.text("rankingSize")}
      disabled={props.disabled}
      onChange={(event) => {
        const value = Number(event.currentTarget.value);
        if (rankLimits.some((n) => n === value)) props.onChange(value);
      }}
    >
      <For each={rankLimits}>
        {(n) => <option value={n}>{props.text("topCount", { count: String(n) })}</option>}
      </For>
    </select>
  );
}

export function StatisticsRankings(props: {
  result: ReadyStatistics;
  text: StatisticsText;
  language: Language;
  table: boolean;
  ingredientId: string | null;
  onIngredient: (id: string | null) => void;
  volume: (n: number) => string;
  money: (n: number) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  blocked: boolean;
}) {
  type Ingredient = StatisticsAnalysis["ingredients"][number];
  type Recipe = StatisticsAnalysis["recipes"][number];
  const [sort, setSort] = createSignal<"volume" | "costs">("volume");
  const [flavorLimit, setFlavorLimit] = createSignal(10);
  const [recipeLimit, setRecipeLimit] = createSignal(10);
  const [flavorPage, setFlavorPage] = createSignal(0);
  const [recipePage, setRecipePage] = createSignal(0);
  createEffect(
    on(
      () => JSON.stringify([props.result.query, sort(), flavorLimit()]),
      () => setFlavorPage(0)
    )
  );
  createEffect(
    on(
      () => JSON.stringify([props.result.query, recipeLimit()]),
      () => setRecipePage(0)
    )
  );
  const ingredients = () => props.result.analysis.ingredients;
  const flavorRows = createMemo(() => {
    const metric = sort(),
      language = props.language;
    return ingredients()
      .filter((i) => i.kind === "Flavor")
      .sort(
        (a, b) =>
          (metric === "volume" ? b.ml - a.ml : b.costs.knownMicros - a.costs.knownMicros) ||
          a.name.localeCompare(b.name, language)
      )
      .slice(0, flavorLimit());
  });
  const recipeRows = createMemo(() => props.result.analysis.recipes.slice(0, recipeLimit()));
  const currentFlavorPage = () =>
    Math.min(flavorPage(), Math.max(0, Math.ceil(flavorRows().length / 10) - 1));
  const currentRecipePage = () =>
    Math.min(recipePage(), Math.max(0, Math.ceil(recipeRows().length / 10) - 1));
  const choices = createMemo<IngredientChoice[]>(() =>
    ingredients().map((row) => ({
      id: row.id,
      name: row.name,
      manufacturer: row.manufacturer,
      kind:
        row.kind === "Flavor" || row.kind === "PG" || row.kind === "VG" || row.kind === "Nicotine"
          ? row.kind
          : "Other"
    }))
  );
  const selected = () => ingredients().find((i) => i.id === props.ingredientId);
  const plotted = () => ingredients().find((i) => i.id === props.result.analysis.ingredientId);
  const trend = createMemo(() => {
    const values = new Map(props.result.analysis.ingredientTrend.map((row) => [row.key, row.ml]));
    return statisticsCalendar(props.result.query, [...values.keys()]).map((key) => ({
      key,
      ml: values.get(key) ?? 0
    }));
  });
  const flavorColumns = createMemo(() => [
    { id: "name", label: props.text("name"), weight: 3, value: (row: Ingredient) => row.name },
    {
      id: "manufacturer",
      label: props.text("manufacturer"),
      weight: 1,
      value: (row: Ingredient) => row.manufacturer
    },
    { id: "ml", label: props.text("volume"), weight: 1, value: (row: Ingredient) => props.volume(row.ml) },
    {
      id: "costs",
      label: props.text("costs"),
      weight: 1,
      value: (row: Ingredient) =>
        row.costs.knownCount || row.costs.unknownCount
          ? statisticsCostLabel(row.costs, props.money, props.text)
          : props.text("noValue")
    }
  ]);
  const recipeColumns = createMemo(() => [
    { id: "name", label: props.text("name"), weight: 3, value: (row: Recipe) => row.name },
    {
      id: "kind",
      label: props.text("kind"),
      weight: 1,
      value: (row: Recipe) => props.text(row.kind === "premix" ? "premix" : "liquid")
    },
    { id: "batches", label: props.text("batches"), weight: 1, value: (row: Recipe) => String(row.batches) },
    { id: "ml", label: props.text("volume"), weight: 1, value: (row: Recipe) => props.volume(row.ml) }
  ]);
  return (
    <>
      <StatisticsSection name="flavors" title={props.text("flavorRanking")}>
        <div class="statistics-section-heading">
          <RankingLimit
            value={flavorLimit()}
            onChange={setFlavorLimit}
            text={props.text}
            disabled={props.blocked}
          />
          <div class="statistics-button-group">
            <For each={["volume", "costs"] as const}>
              {(key) => (
                <button type="button" aria-pressed={sort() === key} onClick={() => setSort(key)}>
                  {props.text(key)}
                </button>
              )}
            </For>
          </div>
        </div>
        <p class="statistics-explanation">{props.text("rankingHint")}</p>
        <div class="statistics-ranking-table">
          <DataTable
            label={props.text("flavorRanking")}
            rows={flavorRows().slice(currentFlavorPage() * 10, (currentFlavorPage() + 1) * 10)}
            columns={flavorColumns()}
            rowId={(row) => row.id}
            language={props.language}
            text={(key) => messages[props.language][key]}
            emptyText={props.text("noRows")}
          />
        </div>
        <Show when={flavorRows().length > 10}>
          <TablePagination
            total={flavorRows().length}
            page={currentFlavorPage()}
            pageSize={10}
            onPage={setFlavorPage}
            disabled={props.blocked}
            text={(key) => messages[props.language][key]}
          />
        </Show>
      </StatisticsSection>
      <StatisticsSection name="recipes" title={props.text("recipeRanking")}>
        <div class="statistics-section-heading">
          <RankingLimit
            value={recipeLimit()}
            onChange={setRecipeLimit}
            text={props.text}
            disabled={props.blocked}
          />
        </div>
        <p class="statistics-explanation">{props.text("recipeHint")}</p>
        <div class="statistics-ranking-table">
          <DataTable
            label={props.text("recipeRanking")}
            rows={recipeRows().slice(currentRecipePage() * 10, (currentRecipePage() + 1) * 10)}
            columns={recipeColumns()}
            rowId={(row) => row.id + row.kind}
            language={props.language}
            text={(key) => messages[props.language][key]}
            emptyText={props.text("noRows")}
          />
        </div>
        <Show when={recipeRows().length > 10}>
          <TablePagination
            total={recipeRows().length}
            page={currentRecipePage()}
            pageSize={10}
            onPage={setRecipePage}
            disabled={props.blocked}
            text={(key) => messages[props.language][key]}
          />
        </Show>
      </StatisticsSection>
      <StatisticsSection name="ingredient" title={props.text("ingredientHistory")}>
        <div class="statistics-section-heading">
          <div class="statistics-ingredient-choice">
            <IngredientDropdown
              rows={choices()}
              target={{
                id: "statistics-ingredient",
                ingredientId: props.ingredientId ?? "",
                name: selected()?.name ?? props.text("chooseIngredient"),
                kind: "Flavor",
                base: undefined
              }}
              label={props.text("chooseIngredient")}
              language={props.language}
              workflow={props.workflow}
              text={(key) => messages[props.language][key]}
              mount={props.mount}
              disabled={props.blocked}
              invalid={false}
              showStock={false}
              allowUnknownManufacturer
              menuMinWidth={440}
              preferAbove={false}
              onSelect={(row) => props.onIngredient(row?.id ?? null)}
            />
          </div>
        </div>
        <Show
          when={plotted()}
          fallback={<p class="statistics-explanation">{props.text("chooseIngredient")}</p>}
        >
          <StatisticsChart
            labels={trend().map((row) =>
              statisticsBucketLabel(row.key, props.result.query.granularity, props.language)
            )}
            series={[
              {
                key: "ingredient",
                label: plotted()!.name,
                color: "var(--stats-ingredientHistory)",
                values: trend().map((row) => row.ml)
              }
            ]}
            label={props.text("ingredientHistory")}
            language={props.language}
            text={props.text}
            format={props.volume}
            mode="bar"
            table={props.table}
          />
        </Show>
      </StatisticsSection>
      <Show when={props.result.analysis.truncated}>
        <p class="statistics-explanation">{props.text("limited")}</p>
      </Show>
    </>
  );
}
