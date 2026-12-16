import { currencyOrEuro } from "../../shared/currency";
import type { VapiDB } from "../db";
import type { StatisticsQuery } from "../../shared/types";
import { statisticsGranularity, statisticsCalendarKey } from "../../shared/statistics-date-range";
import {
  statisticsResultSchema,
  statisticsSelectionSchema,
  type StatisticsResult
} from "../../shared/application/statistics-contract";

/** Per-profile, bounded read cache. Writes and local day changes invalidate even empty results. */
export function createStatisticsService() {
  let cached: {
    database: VapiDB;
    revision: string;
    day: string;
    key: string;
    result: StatisticsResult;
  } | null = null;
  return {
    reset: () => {
      cached = null;
    },
    query: (database: VapiDB, input: unknown) => {
      const key = JSON.stringify(statisticsSelectionSchema.parse(input));
      const revision = database.readRevision();
      const day = statisticsCalendarKey();
      if (
        cached?.database === database &&
        cached.revision === revision &&
        cached.day === day &&
        cached.key === key
      )
        return cached.result;
      const result = queryStatistics(database, input);
      cached = { database, revision, day, key, result };
      return result;
    }
  };
}

export function queryStatistics(database: VapiDB, input: unknown) {
  const selected = statisticsSelectionSchema.parse(input);
  const preferences = JSON.parse(database.getAppState("app_preferences_v1") ?? "{}");
  const settings = JSON.parse(preferences["vapi-settings-v2"] ?? "{}");
  if (settings.statisticsEnabled !== true)
    return statisticsResultSchema.parse({ status: "disabled", reason: "statistics" });
  const stockCurrency = currencyOrEuro(settings.currency);
  const currency = selected.currency ?? stockCurrency;
  let query: StatisticsQuery = {
    fromDate: selected.fromDate,
    toDate: selected.toDate,
    granularity: statisticsGranularity(selected.fromDate, selected.toDate, Date.now())
  };
  let dataset = database.queryStatistics(query);
  const clamp = (value: string | null, fallback: string) =>
    !value ? fallback : value > dataset.maxDate ? dataset.maxDate : value;
  const toDate = clamp(selected.toDate, dataset.maxDate);
  const fromDate = clamp(selected.fromDate, dataset.minDate < toDate ? dataset.minDate : toDate);
  const resolved: StatisticsQuery = {
    fromDate,
    toDate,
    granularity: statisticsGranularity(fromDate, toDate, Date.now())
  };
  if (
    query.granularity !== resolved.granularity ||
    (query.fromDate ?? dataset.minDate) !== fromDate ||
    (query.toDate ?? dataset.maxDate) !== toDate
  ) {
    query = resolved;
    dataset = database.queryStatistics(query);
  }
  return statisticsResultSchema.parse({
    status: "ready",
    dataset,
    query: resolved,
    currency,
    analysis: database.queryStatisticsAnalysis(resolved, {
      currency,
      stockCurrency,
      ingredientId: selected.ingredientId,
      flavors: selected.flavors
    })
  });
}
