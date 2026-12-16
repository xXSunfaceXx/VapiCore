import type { VapiDB } from "../db";
import { writePrivateFileAtomic } from "../private-files";
import { exportPath } from "./exchange-files";
import { ExchangeError } from "./exchange-error";
import { queryStatistics } from "./statistics-service";
import { statisticsExportSchema, type ReadyStatistics } from "../../shared/application/statistics-contract";
import type { ExchangePorts } from "./exchange-service";
import { defaultFlavorAnalysisSelection } from "../../shared/application/flavor-analysis-contract";

const cell = (value: string | number | null) => {
  let text = String(value ?? "").replace(/\p{Cc}/gu, (char) =>
    ["\t", "\n", "\r"].includes(char) ? char : ""
  );
  if (/^\s*[=+@-]/u.test(text) && typeof value !== "number") text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};
/** Aggregates only. Stable English column identifiers and decimal points make the CSV reusable in spreadsheets. */
export function statisticsCsv(result: ReadyStatistics): string {
  if (!result.analysis.flavors) throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
  const lines: string[] = [];
  let bytes = 3;
  const append = (row: Array<string | number | null>) => {
    const line = row.map(cell).join(",") + "\r\n";
    bytes += Buffer.byteLength(line);
    if (bytes > 16 * 1024 * 1024) throw new ExchangeError("EXCHANGE_FILE_TOO_LARGE");
    lines.push(line);
  };
  append([
    "section",
    "from",
    "to",
    "currency",
    "id",
    "name",
    "manufacturer",
    "kind",
    "period",
    "measure",
    "value",
    "status"
  ]);
  const add = (
    section: string,
    measure: string,
    value: number | null,
    options: {
      id?: string;
      name?: string;
      manufacturer?: string;
      kind?: string;
      period?: string;
      status?: string;
      from?: string | null;
      to?: string | null;
      currency?: string;
    } = {}
  ) =>
    append([
      section,
      options.from ?? result.query.fromDate,
      options.to ?? result.query.toDate,
      options.currency ?? result.currency,
      options.id ?? "",
      options.name ?? "",
      options.manufacturer ?? "",
      options.kind ?? "",
      options.period ?? "",
      measure,
      value,
      options.status ?? "known"
    ]);
  const summary = result.analysis.summary;
  for (const key of [
    "liquidMl",
    "premixMl",
    "liquidBatches",
    "premixBatches",
    "untrackedBatches",
    "pricedLiquidMl",
    "unpricedLiquidBatches"
  ] as const)
    add("summary", key, summary[key]);
  add(
    "summary",
    "liquidCostPer100Ml",
    summary.pricedLiquidMl > 0 ? summary.pricedLiquidMicros / 10000 / summary.pricedLiquidMl : null,
    { status: summary.pricedLiquidMl > 0 ? "complete-batches-only" : "unknown" }
  );
  for (const key of ["mixing", "purchases"] as const) {
    const cost = summary[key];
    add(
      "summary",
      key + "Cost",
      cost.knownCount ? cost.knownMicros / 1000000 : cost.unknownCount ? null : 0,
      { status: cost.unknownCount ? "incomplete" : "known" }
    );
    add("summary", key + "UnknownCount", cost.unknownCount);
  }
  for (const bucket of result.dataset.buckets) {
    for (const [measure, value] of Object.entries(bucket.consumption))
      add("consumption", measure, value, { period: bucket.key });
    for (const premix of bucket.premixes)
      add("premix", "ml", premix.ml, { period: bucket.key, id: premix.recipeId, name: premix.recipeName });
    const cost = bucket.costsByCurrency[result.currency];
    if (cost) {
      add("mixing", "cost", cost.knownComponentCount ? cost.mixingMicros / 1000000 : null, {
        period: bucket.key,
        status: cost.unknownComponentCount ? "incomplete" : "known"
      });
      add("mixing", "unknownCount", cost.unknownComponentCount, { period: bucket.key });
    }
  }
  for (const row of result.analysis.purchases) {
    add("purchases", "cost", row.costs.knownCount ? row.costs.knownMicros / 1000000 : null, {
      period: row.key,
      status: row.costs.unknownCount
        ? "incomplete"
        : row.costs.knownCount
          ? "known"
          : "no-records-in-currency"
    });
    add("purchases", "unknownCount", row.costs.unknownCount, { period: row.key });
  }
  for (const row of result.analysis.ingredients) {
    add("ingredients", "ml", row.ml, row);
    add("ingredients", "cost", row.costs.knownCount ? row.costs.knownMicros / 1000000 : null, {
      ...row,
      status: row.costs.unknownCount
        ? "incomplete"
        : row.costs.knownCount
          ? "known"
          : "no-records-in-currency"
    });
  }
  for (const row of result.analysis.recipes) {
    add("recipes", "ml", row.ml, row);
    add("recipes", "batches", row.batches, row);
  }
  const stock = result.analysis.stock;
  add("stock", "ml", stock.ml, { from: stock.asOf, to: stock.asOf, currency: stock.currency });
  add(
    "stock",
    "estimatedCost",
    stock.costs.knownCount ? stock.costs.knownMicros / 1000000 : stock.costs.unknownCount ? null : 0,
    {
      from: stock.asOf,
      to: stock.asOf,
      currency: stock.currency,
      status: stock.costs.unknownCount ? "incomplete-estimate" : "estimate"
    }
  );
  const flavors = result.analysis.flavors;
  const current = { from: "", to: "", currency: "", period: "current-recipes" };
  const recipeRating = flavors.selection.recipeRating;
  add("recipe-flavor-filters", "recipeRating", recipeRating ? Number(recipeRating) || 0 : null, {
    ...current,
    status: recipeRating === "zero" ? "without-stars" : recipeRating ? "minimum" : "all"
  });
  add("recipe-flavor-filters", "ingredient", null, {
    ...current,
    id: flavors.selection.ingredientId ?? "",
    status: flavors.selection.view
  });
  add("recipe-flavor-filters", "selectedCombination", null, {
    ...current,
    id: JSON.stringify([...flavors.selection.selectedIds].sort()),
    status: flavors.selection.view
  });
  for (const row of flavors.rows) {
    const options = {
      ...current,
      id: row.id,
      name: row.flavors.map((flavor) => flavor.name).join(" + "),
      manufacturer: row.flavors.map((flavor) => flavor.manufacturer).join(" + ")
    };
    add("recipe-flavors", "recipes", row.recipes, options);
    add("recipe-flavors", "ratedRecipes", row.rated, options);
    add("recipe-flavors", "unratedRecipes", row.unrated, options);
    add("recipe-flavors", "averageRecipeRating", row.average, { ...options, status: "rated-recipes-only" });
  }
  for (const recipe of flavors.recipes)
    add("matching-recipes", "rating", recipe.rating, {
      ...current,
      id: recipe.id,
      name: recipe.name,
      status: recipe.rating > 0 ? "rated" : "without-stars"
    });
  add("coverage", "recipeFlavorLimited", Number(flavors.truncated), current);
  add("coverage", "rankingLimited", Number(result.analysis.truncated));
  return "\uFEFF" + lines.join("");
}

export function createStatisticsExport(deps: {
  access: <T>(operation: (db: VapiDB) => T | Promise<T>) => Promise<T>;
  pickExport?: ExchangePorts["pickExport"];
  generation: () => number;
  profileDirectory: string;
}) {
  let busy = false;
  return async (input: unknown) => {
    const command = statisticsExportSchema.parse(input);
    if (!deps.pickExport) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
    if (busy) throw new ExchangeError("EXCHANGE_BUSY");
    busy = true;
    try {
      const captured = await deps.access((db) => {
        const result = queryStatistics(db, {
          ...command.selection,
          flavors: command.selection.flavors ?? defaultFlavorAnalysisSelection()
        });
        if (result.status !== "ready") throw new ExchangeError("EXCHANGE_UNAVAILABLE");
        return {
          db,
          generation: deps.generation(),
          csv: statisticsCsv(result),
          name: `VapiCore-statistics-${result.query.fromDate}-${result.query.toDate}.csv`
        };
      });
      const target = await deps.pickExport({
        name: captured.name,
        extension: "csv",
        language: command.language
      });
      if (!target) return false;
      return await deps.access(async (db) => {
        if (db !== captured.db || deps.generation() !== captured.generation)
          throw new ExchangeError("EXCHANGE_EXPIRED");
        try {
          await writePrivateFileAtomic(exportPath(target, "csv", deps.profileDirectory), captured.csv);
        } catch {
          throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
        }
        return true;
      });
    } finally {
      busy = false;
    }
  };
}
