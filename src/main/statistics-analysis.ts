import { isCurrencyCode } from "../shared/currency";
import { readRecipeFlavorAnalysis } from "./recipe-flavor-analysis";
import type { FlavorAnalysisSelection } from "../shared/application/flavor-analysis-contract";
import type Database from "./sqlite-driver";
import type { StatisticsQuery, CurrencyCode } from "../shared/types";
import { statisticsDayBoundary, statisticsLocalDate } from "../shared/statistics-date-range";
import type {
  StatisticsAnalysis,
  StatisticsMoney,
  StatisticsSummary
} from "../shared/application/statistics-analysis-contract";

// These rows represent physical sources consumed by the base calculator. Output stock is separate.
export const baseConsumptionLedger = `source = 'base-calculator:mix' AND item_type = 'ingredient'
  AND event_type = 'mix-consumption' AND batch_id IS NULL AND delta_ml < 0`;

const limit = 5000;
// The recipe type describes the source. A premix-stock component identifies finished liquid made from concentrate.
const outputBatches = `(SELECT original.*, CASE WHEN original.recipe_kind_snapshot = 'premix'
  AND NOT EXISTS (SELECT 1 FROM mix_batch_components used WHERE used.batch_id = original.id AND used.role = 'premix-stock')
  THEN 'premix' ELSE 'recipe' END AS output_kind FROM mix_batches original)`;
const activeBatch = "b.id NOT IN (SELECT value FROM json_each(@reset, '$.batches'))";
const activeLedger = "l.id NOT IN (SELECT value FROM json_each(@reset, '$.ledger'))";
const batchRange =
  "(@fromAt IS NULL OR datetime(b.mixed_at) >= datetime(@fromAt)) AND (@toAt IS NULL OR datetime(b.mixed_at) <= datetime(@toAt))";
const ledgerRange =
  "(@fromAt IS NULL OR datetime(l.created_at) >= datetime(@fromAt)) AND (@toAt IS NULL OR datetime(l.created_at) <= datetime(@toAt))";
const money = (alias: string) => `
  COALESCE(SUM(CASE WHEN ${alias}.cost_status = 'known' AND ${alias}.total_cost_micros IS NOT NULL
    THEN MAX(0, ${alias}.total_cost_micros) ELSE 0 END), 0) AS knownMicros,
  COALESCE(SUM(CASE WHEN ${alias}.cost_status = 'known' AND ${alias}.total_cost_micros IS NOT NULL THEN 1 ELSE 0 END), 0) AS knownCount,
  COALESCE(SUM(CASE WHEN ${alias}.cost_status != 'known' OR ${alias}.total_cost_micros IS NULL THEN 1 ELSE 0 END), 0) AS unknownCount`;
const parameters = (query: StatisticsQuery, reset: string, currency: CurrencyCode) => ({
  reset,
  currency,
  fromAt: query.fromDate ? statisticsDayBoundary(query.fromDate) : null,
  toAt: query.toDate ? statisticsDayBoundary(query.toDate, true) : null
});

function readStatisticsSummary(
  db: Database.Database,
  query: StatisticsQuery,
  reset: string,
  currency: CurrencyCode
): StatisticsSummary {
  const params = parameters(query, reset, currency);
  const production = db
    .prepare(
      `SELECT
    COALESCE(SUM(CASE WHEN b.output_kind = 'recipe' THEN MAX(0, b.produced_ml) ELSE 0 END), 0) AS liquidMl,
    COALESCE(SUM(CASE WHEN b.output_kind = 'premix' THEN MAX(0, b.produced_ml) ELSE 0 END), 0) AS premixMl,
    COUNT(CASE WHEN b.output_kind = 'recipe' THEN 1 END) AS liquidBatches,
    COUNT(CASE WHEN b.output_kind = 'premix' THEN 1 END) AS premixBatches,
    COUNT(CASE WHEN EXISTS (SELECT 1 FROM mix_batch_components c WHERE c.batch_id = b.id AND c.untracked_ml > 0) THEN 1 END) AS untrackedBatches,
    COALESCE(SUM(CASE WHEN b.output_kind = 'recipe' AND b.currency = @currency AND b.cost_complete = 1 AND b.total_cost_micros IS NOT NULL
      THEN MAX(0, b.produced_ml) ELSE 0 END), 0) AS pricedLiquidMl,
    COALESCE(SUM(CASE WHEN b.output_kind = 'recipe' AND b.currency = @currency AND b.cost_complete = 1 AND b.total_cost_micros IS NOT NULL
      THEN MAX(0, b.total_cost_micros) ELSE 0 END), 0) AS pricedLiquidMicros,
    COUNT(CASE WHEN b.output_kind = 'recipe' AND b.currency = @currency AND (b.cost_complete != 1 OR b.total_cost_micros IS NULL) THEN 1 END) AS unpricedLiquidBatches
    FROM ${outputBatches} b WHERE ${activeBatch} AND ${batchRange}`
    )
    .get(params) as Omit<StatisticsSummary, "mixing" | "purchases" | "otherCurrencies">;
  const mixing = db
    .prepare(
      `SELECT ${money("c")} FROM mix_batch_components c
    JOIN mix_batches b ON b.id = c.batch_id
    WHERE ${activeBatch} AND ${batchRange} AND c.role != 'premix-stock' AND c.amount_ml > 0 AND c.currency = @currency`
    )
    .get(params) as StatisticsMoney;
  const purchases = db
    .prepare(
      `SELECT ${money("l")} FROM inventory_ledger l
    WHERE ${activeLedger} AND ${ledgerRange} AND l.event_type = 'purchase' AND l.delta_ml > 0 AND l.currency = @currency`
    )
    .get(params) as StatisticsMoney;
  const otherCurrencies = (
    db
      .prepare(
        `SELECT DISTINCT currency FROM (
    SELECT b.currency FROM mix_batches b WHERE ${activeBatch} AND ${batchRange}
    UNION SELECT l.currency FROM inventory_ledger l WHERE ${activeLedger} AND ${ledgerRange} AND l.event_type = 'purchase' AND l.delta_ml > 0
  ) WHERE currency != @currency ORDER BY currency`
      )
      .all(params) as { currency: string }[]
  )
    .map((row) => row.currency)
    .filter(isCurrencyCode);
  return { ...production, mixing, purchases, otherCurrencies };
}

export function readStatisticsAnalysis(
  db: Database.Database,
  query: StatisticsQuery,
  reset: string,
  options: {
    currency: CurrencyCode;
    stockCurrency: CurrencyCode;
    ingredientId?: string | null;
    flavors?: FlavorAnalysisSelection;
  }
): StatisticsAnalysis {
  const params = parameters(query, reset, options.currency);
  const dateFormat = query.granularity === "day" ? "%Y-%m-%d" : "%Y-%m";
  const ingredients = db
    .prepare(
      `WITH events AS (
    SELECT c.item_id, c.item_name_snapshot, c.manufacturer_snapshot, c.item_kind_snapshot, c.tracked_ml,
      c.currency, c.cost_status, c.total_cost_micros, b.mixed_at, b.id AS batch_id, c.line_no
    FROM mix_batch_components c JOIN mix_batches b ON b.id = c.batch_id
    WHERE ${activeBatch} AND ${batchRange} AND c.role != 'premix-stock' AND c.item_id IS NOT NULL AND c.tracked_ml > 0
    UNION ALL
    SELECT l.item_id, l.item_name_snapshot, '', l.item_kind_snapshot, -l.delta_ml,
      l.currency, l.cost_status, l.total_cost_micros, l.created_at, l.operation_id, l.id
    FROM inventory_ledger l WHERE ${baseConsumptionLedger} AND ${activeLedger} AND ${ledgerRange}
  ), components AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY datetime(mixed_at) DESC, batch_id DESC, line_no DESC) AS latest FROM events
  ), totals AS (SELECT item_id AS id,
    MAX(CASE WHEN latest = 1 THEN item_name_snapshot END) AS name,
    MAX(CASE WHEN latest = 1 THEN manufacturer_snapshot END) AS manufacturer,
    MAX(CASE WHEN latest = 1 THEN item_kind_snapshot END) AS kind,
    SUM(tracked_ml) AS ml,
    SUM(CASE WHEN currency = @currency AND cost_status = 'known' AND total_cost_micros IS NOT NULL THEN MAX(0, total_cost_micros) ELSE 0 END) AS knownMicros,
    COUNT(CASE WHEN currency = @currency AND cost_status = 'known' AND total_cost_micros IS NOT NULL THEN 1 END) AS knownCount,
    COUNT(CASE WHEN currency = @currency AND (cost_status != 'known' OR total_cost_micros IS NULL) THEN 1 END) AS unknownCount
    FROM components GROUP BY item_id), ranked AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY kind ORDER BY ml DESC, id) AS volume_rank,
        ROW_NUMBER() OVER (PARTITION BY kind ORDER BY knownMicros DESC, id) AS cost_rank FROM totals
    ) SELECT id, name, manufacturer, kind, ml, knownMicros, knownCount, unknownCount FROM ranked
    ORDER BY CASE WHEN kind = 'Flavor' AND (volume_rank <= 100 OR cost_rank <= 100) THEN 0 ELSE 1 END, ml DESC, id LIMIT ${limit + 1}`
    )
    .all(params) as Array<Omit<StatisticsAnalysis["ingredients"][number], "costs"> & StatisticsMoney>;
  const recipes = db
    .prepare(
      `WITH batches AS (
    SELECT b.*, ROW_NUMBER() OVER (PARTITION BY b.recipe_id, b.output_kind ORDER BY datetime(b.mixed_at) DESC, b.id DESC) AS latest
    FROM ${outputBatches} b WHERE ${activeBatch} AND ${batchRange}
  ) SELECT recipe_id AS id, output_kind AS kind,
    MAX(CASE WHEN latest = 1 THEN recipe_name_snapshot END) AS name,
    COUNT(*) AS batches, SUM(MAX(0, produced_ml)) AS ml
    FROM batches GROUP BY recipe_id, output_kind ORDER BY batches DESC, ml DESC, id LIMIT ${limit + 1}`
    )
    .all(params) as StatisticsAnalysis["recipes"];
  const purchases = db
    .prepare(
      `SELECT strftime('${dateFormat}', l.created_at, 'localtime') AS key, ${money("l")}
    FROM inventory_ledger l WHERE ${activeLedger} AND ${ledgerRange} AND l.event_type = 'purchase' AND l.delta_ml > 0 AND l.currency = @currency
    GROUP BY key ORDER BY key`
    )
    .all(params) as Array<StatisticsMoney & { key: string }>;
  const ingredientTrend = options.ingredientId
    ? (db
        .prepare(
          `SELECT strftime('${dateFormat}', at, 'localtime') AS key, SUM(ml) AS ml FROM (
      SELECT b.mixed_at AS at, c.tracked_ml AS ml FROM mix_batch_components c JOIN mix_batches b ON b.id = c.batch_id
      WHERE ${activeBatch} AND ${batchRange} AND c.role != 'premix-stock' AND c.item_id = @ingredientId AND c.tracked_ml > 0
      UNION ALL SELECT l.created_at, -l.delta_ml FROM inventory_ledger l
      WHERE ${baseConsumptionLedger} AND ${activeLedger} AND ${ledgerRange} AND l.item_id = @ingredientId
    ) GROUP BY key ORDER BY key`
        )
        .all({ ...params, ingredientId: options.ingredientId }) as StatisticsAnalysis["ingredientTrend"])
    : [];
  // Current stock is an estimate at current ingredient prices, independent of the selected history period.
  const stock = db
    .prepare(
      `SELECT COALESCE(SUM(stock_ml), 0) AS ml,
    COALESCE(SUM(CASE WHEN cost_per_ml IS NOT NULL THEN MAX(0, cost_per_ml) * stock_ml * 1000000 ELSE 0 END), 0) AS knownMicros,
    COUNT(CASE WHEN cost_per_ml IS NOT NULL THEN 1 END) AS knownCount,
    COUNT(CASE WHEN cost_per_ml IS NULL THEN 1 END) AS unknownCount
    FROM ingredients WHERE is_stashed = 1 AND stock_ml > 0`
    )
    .get() as StatisticsMoney & { ml: number };
  const asOf = statisticsLocalDate();
  const costsOf = ({ knownMicros, knownCount, unknownCount }: StatisticsMoney): StatisticsMoney => ({
    knownMicros,
    knownCount,
    unknownCount
  });
  return {
    summary: readStatisticsSummary(db, query, reset, options.currency),
    // Current recipe combinations are requested explicitly by the CSV export, not the history page.
    flavors: options.flavors ? readRecipeFlavorAnalysis(db, options.flavors) : null,
    ingredients: ingredients.slice(0, limit).map(({ knownMicros, knownCount, unknownCount, ...row }) => ({
      ...row,
      costs: { knownMicros, knownCount, unknownCount }
    })),
    recipes: recipes.slice(0, limit),
    truncated: ingredients.length > limit || recipes.length > limit,
    purchases: purchases.map((row) => ({ key: row.key, costs: costsOf(row) })),
    ingredientTrend,
    ingredientId: options.ingredientId ?? null,
    stock: {
      asOf,
      currency: options.stockCurrency,
      ml: stock.ml,
      costs: costsOf(stock)
    }
  };
}
