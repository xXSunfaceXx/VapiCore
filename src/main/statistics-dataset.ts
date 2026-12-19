import { STATISTICS_RESET_KEY, statisticsReset } from "./statistics-reset";
import { baseConsumptionLedger } from "./statistics-analysis";
import {
  isStatisticsDate,
  statisticsDayBoundary,
  statisticsLocalDate
} from "../shared/statistics-date-range";
import type Database from "./sqlite-driver";
import type {
  CurrencyCode,
  IngredientRow,
  StatisticsBucket,
  StatisticsDataset,
  StatisticsQuery
} from "../shared/types";
import type { VapiDB } from "./db";

export function readStatisticsDataset(
  db: Database.Database,
  state: Pick<VapiDB, "getAppState">,
  query: StatisticsQuery
): StatisticsDataset {
  const dateFormat = query.granularity === "day" ? "%Y-%m-%d" : "%Y-%m";
  const reset = JSON.stringify(statisticsReset(state.getAppState(STATISTICS_RESET_KEY)));
  const parameters: Record<string, string> = { statisticsReset: reset };
  const activeBatch = (id: string) =>
    `${id} NOT IN (SELECT value FROM json_each(@statisticsReset, '$.batches'))`;
  const activeLedger = "id NOT IN (SELECT value FROM json_each(@statisticsReset, '$.ledger'))";
  if (query.fromDate) parameters.fromAt = statisticsDayBoundary(query.fromDate);
  parameters.toAt = statisticsDayBoundary(query.toDate ?? statisticsLocalDate(), true);
  const rangeWhere = (column: string) => {
    const predicates: string[] = [];
    if (parameters.fromAt) predicates.push(`datetime(${column}) >= datetime(@fromAt)`);
    if (parameters.toAt) predicates.push(`datetime(${column}) <= datetime(@toAt)`);
    return predicates.join(" AND ") || "1";
  };
  const componentBucket = `strftime('${dateFormat}', batch.mixed_at, 'localtime')`;

  type ConsumptionRow = {
    bucket: string;
    flavor_ml: number;
    nicotine_ml: number;
    pg_ml: number;
    vg_ml: number;
    vpg_ml: number;
    premix_ml: number;
    total_ml: number;
  };
  type CostRow = {
    bucket: string;
    currency: CurrencyCode;
    mixing_micros: number;
    known_component_count: number;
    unknown_component_count: number;
  };
  type PremixRow = {
    bucket: string;
    recipe_id: string;
    recipe_name: string;
    consumed_ml: number;
  };

  const consumptionRows = db
    .prepare(
      `SELECT ${componentBucket} AS bucket,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'Flavor'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS flavor_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'Nicotine'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS nicotine_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'PG'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS pg_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'VG'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS vg_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'Other'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS vpg_ml,
          SUM(CASE WHEN component.role = 'premix-stock'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS premix_ml,
          SUM(CASE WHEN component.role = 'premix-stock'
                     OR component.item_kind_snapshot IN ('Flavor', 'Nicotine', 'PG', 'VG', 'Other')
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS total_ml
         FROM mix_batches AS batch
         JOIN mix_batch_components AS component ON component.batch_id = batch.id
         WHERE ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
         GROUP BY bucket
         ORDER BY bucket`
    )
    .all(parameters) as ConsumptionRow[];

  const costRows = db
    .prepare(
      `SELECT ${componentBucket} AS bucket, component.currency,
          SUM(CASE WHEN component.cost_status = 'known' AND component.total_cost_micros IS NOT NULL
                   THEN component.total_cost_micros ELSE 0 END) AS mixing_micros,
          SUM(CASE WHEN component.cost_status = 'known' AND component.total_cost_micros IS NOT NULL
                   THEN 1 ELSE 0 END) AS known_component_count,
          SUM(CASE WHEN component.cost_status != 'known' OR component.total_cost_micros IS NULL
                   THEN 1 ELSE 0 END) AS unknown_component_count
         FROM mix_batches AS batch
         JOIN mix_batch_components AS component ON component.batch_id = batch.id
         WHERE component.role != 'premix-stock'
           AND component.amount_ml > 0
           AND ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
         GROUP BY bucket, component.currency
         ORDER BY bucket, component.currency`
    )
    .all(parameters) as CostRow[];

  const premixRows = db
    .prepare(
      `SELECT bucket, recipe_id, recipe_name, SUM(consumed_ml) AS consumed_ml
         FROM (
           SELECT ${componentBucket} AS bucket,
             COALESCE(component.item_id, batch.recipe_id) AS recipe_id,
             component.item_name_snapshot AS recipe_name,
             MAX(0, component.tracked_ml) AS consumed_ml,
             julianday(batch.mixed_at) AS consumed_at
           FROM mix_batches AS batch
           JOIN mix_batch_components AS component ON component.batch_id = batch.id
           WHERE component.role = 'premix-stock'
             AND ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
           UNION ALL
           SELECT strftime('${dateFormat}', created_at, 'localtime') AS bucket,
             item_id AS recipe_id,
             item_name_snapshot AS recipe_name,
             MAX(0, -delta_ml) AS consumed_ml,
             julianday(created_at) AS consumed_at
           FROM inventory_ledger
           WHERE source = 'premix:mix'
             AND event_type = 'consumption'
             AND batch_id IS NULL
             AND delta_ml < 0
             AND ${activeLedger} AND ${rangeWhere("created_at")}
         )
         GROUP BY bucket, recipe_id, recipe_name
         ORDER BY bucket, MAX(consumed_at), recipe_name COLLATE NOCASE, recipe_name, recipe_id`
    )
    .all(parameters) as PremixRow[];

  const createBucket = (key: string): StatisticsBucket => ({
    key,
    consumption: {
      flavorMl: 0,
      nicotineMl: 0,
      pgMl: 0,
      vgMl: 0,
      vpgMl: 0,
      premixMl: 0,
      totalMl: 0
    },
    premixes: [],
    costsByCurrency: {}
  });
  const buckets = new Map<string, StatisticsBucket>();
  const bucketFor = (key: string) => {
    const existing = buckets.get(key);
    if (existing) return existing;
    const created = createBucket(key);
    buckets.set(key, created);
    return created;
  };

  for (const row of consumptionRows) {
    const bucket = bucketFor(row.bucket);
    bucket.consumption.flavorMl = Number(row.flavor_ml) || 0;
    bucket.consumption.nicotineMl = Number(row.nicotine_ml) || 0;
    bucket.consumption.pgMl = Number(row.pg_ml) || 0;
    bucket.consumption.vgMl = Number(row.vg_ml) || 0;
    bucket.consumption.vpgMl = Number(row.vpg_ml) || 0;
    bucket.consumption.premixMl = Number(row.premix_ml) || 0;
    bucket.consumption.totalMl = Number(row.total_ml) || 0;
  }
  const baseUsage = db
    .prepare(
      `SELECT strftime('${dateFormat}', created_at, 'localtime') AS bucket, item_kind_snapshot AS kind, SUM(-delta_ml) AS ml
       FROM inventory_ledger WHERE ${baseConsumptionLedger} AND ${activeLedger} AND ${rangeWhere("created_at")}
       GROUP BY bucket, kind`
    )
    .all(parameters) as { bucket: string; kind: IngredientRow["kind"]; ml: number }[];
  const usageField = {
    Flavor: "flavorMl",
    Nicotine: "nicotineMl",
    PG: "pgMl",
    VG: "vgMl",
    Other: "vpgMl"
  } as const;
  for (const row of baseUsage) {
    const field = usageField[row.kind];
    if (!field) continue;
    const consumption = bucketFor(row.bucket).consumption;
    consumption[field] += row.ml;
    consumption.totalMl += row.ml;
  }
  for (const row of premixRows) {
    bucketFor(row.bucket).premixes.push({
      recipeId: String(row.recipe_id ?? "").trim(),
      recipeName: String(row.recipe_name ?? "").trim() || String(row.recipe_id ?? "").trim(),
      ml: Number(row.consumed_ml) || 0
    });
  }
  for (const bucket of buckets.values()) {
    const completePremixMl = bucket.premixes.reduce((total, premix) => total + premix.ml, 0);
    const legacyDifferenceMl = Math.max(0, completePremixMl - bucket.consumption.premixMl);
    bucket.consumption.premixMl = completePremixMl;
    bucket.consumption.totalMl += legacyDifferenceMl;
  }
  for (const row of costRows) {
    bucketFor(row.bucket).costsByCurrency[row.currency] = {
      mixingMicros: Number(row.mixing_micros) || 0,
      knownComponentCount: Number(row.known_component_count) || 0,
      unknownComponentCount: Number(row.unknown_component_count) || 0
    };
  }

  type MetadataRow = {
    batch_count: number;
    component_count: number;
    legacy_premix_count: number;
    has_unknown_cost: number;
  };
  const metadata = db
    .prepare(
      `SELECT
          (SELECT COUNT(*) FROM mix_batches WHERE ${activeBatch("id")} AND ${rangeWhere("mixed_at")}) AS batch_count,
          (SELECT COUNT(*)
             FROM mix_batch_components AS component
             JOIN mix_batches AS batch ON batch.id = component.batch_id
            WHERE ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}) AS component_count,
          (SELECT COUNT(*)
             FROM inventory_ledger
            WHERE source = 'premix:mix'
              AND event_type = 'consumption'
              AND batch_id IS NULL
              AND delta_ml < 0
              AND ${activeLedger} AND ${rangeWhere("created_at")}) AS legacy_premix_count,
          (SELECT EXISTS(
             SELECT 1
             FROM mix_batch_components AS component
             JOIN mix_batches AS batch ON batch.id = component.batch_id
             WHERE component.role != 'premix-stock'
               AND component.amount_ml > 0
               AND (component.cost_status != 'known' OR component.total_cost_micros IS NULL)
               AND ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
           )) AS has_unknown_cost`
    )
    .get(parameters) as MetadataRow;
  const bounds = db
    .prepare(
      `SELECT datetime(MIN(at), 'localtime') AS min_at
         FROM (
           SELECT MIN(datetime(mixed_at)) AS at FROM mix_batches WHERE ${activeBatch("id")}
           UNION ALL
           SELECT MIN(datetime(created_at)) AS at FROM inventory_ledger
           WHERE ((event_type = 'purchase' AND delta_ml > 0) OR (${baseConsumptionLedger})) AND ${activeLedger}
           UNION ALL
           SELECT MIN(datetime(created_at)) AS at
           FROM inventory_ledger
           WHERE source = 'premix:mix'
             AND event_type = 'consumption'
             AND batch_id IS NULL
             AND delta_ml < 0 AND ${activeLedger}
         )`
    )
    .get({ statisticsReset: reset }) as { min_at: string | null };
  const today = statisticsLocalDate();
  let createdDate: string | null = null;
  try {
    const createdAt: unknown = JSON.parse(state.getAppState("database_created_at_v1") ?? "null");
    if (typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt))) {
      const candidate = statisticsLocalDate(Date.parse(createdAt));
      if (isStatisticsDate(candidate) && candidate <= today) createdDate = candidate;
    }
  } catch {
    // Legacy profiles have no creation record. Their earliest history remains the start boundary.
  }
  const historyDate = bounds.min_at ? String(bounds.min_at).slice(0, 10) : null;
  const minDate = [createdDate, historyDate, today]
    .filter((value): value is string => value !== null)
    .sort()[0]!;

  return {
    buckets: Array.from(buckets.values()).sort((left, right) => left.key.localeCompare(right.key)),
    minDate,
    maxDate: today,
    hasUnknownCostData: Boolean(metadata.has_unknown_cost),
    complete: true,
    sourceRows: {
      mixBatches: Number(metadata.batch_count) || 0,
      mixComponents: Number(metadata.component_count) || 0,
      legacyPremixEvents: Number(metadata.legacy_premix_count) || 0
    }
  };
}
