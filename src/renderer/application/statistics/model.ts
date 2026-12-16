import { buildStatisticsChartData } from "../../components/statistics/statistics-chart-data";
import { statisticsBucketLabel } from "../../../shared/statistics-date-range";
import { MONEY_MICROS_PER_UNIT } from "../../../shared/domain/money/fixed-point";
import type { ReadyStatistics, StatisticsPreferences } from "../../../shared/application/statistics-contract";
import type { Language } from "../../labels";
import type { StatisticsText } from "./text";
import { statisticsCalendar } from "./calendar";

export type StatisticsSeries = {
  key: string;
  label: string;
  color: string;
  values: Array<number | null>;
  dashed?: boolean;
  valueLabels?: string[];
};
const premixColors = [
  "var(--stats-flavor)",
  "var(--stats-pg)",
  "var(--stats-vg)",
  "var(--stats-total)",
  "var(--stats-vpg)",
  "var(--stats-premix)",
  "var(--stats-nicotine)"
];
const premixColor = (recipeId: string) => {
  let hash = 2166136261;
  for (const character of recipeId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return premixColors[(hash >>> 0) % premixColors.length]!;
};
export const consumptionMeta = (text: StatisticsText) =>
  [
    { key: "total", label: text("total"), color: "var(--stats-total)", dashed: true },
    { key: "flavor", label: text("flavor"), color: "var(--stats-flavor)" },
    { key: "nicotine", label: text("nicotine"), color: "var(--stats-nicotine)" },
    { key: "pg", label: "PG", color: "var(--stats-pg)" },
    { key: "vg", label: "VG", color: "var(--stats-vg)" },
    { key: "vpg", label: text("vpg"), color: "var(--stats-vpg)" },
    { key: "premix", label: text("premix"), color: "var(--stats-premix)" }
  ] as const;
export function hasStatisticsHistory(result: ReadyStatistics): boolean {
  const summary = result.analysis.summary;
  return (
    summary.liquidBatches > 0 ||
    summary.premixBatches > 0 ||
    summary.purchases.knownCount > 0 ||
    summary.purchases.unknownCount > 0 ||
    summary.mixing.knownCount > 0 ||
    summary.mixing.unknownCount > 0 ||
    summary.otherCurrencies.length > 0 ||
    result.dataset.buckets.some((bucket) => bucket.consumption.totalMl > 0)
  );
}

export function statisticsPresentation(
  result: ReadyStatistics | null,
  preferences: StatisticsPreferences,
  language: Language,
  text: StatisticsText
) {
  const dataset = result?.dataset;
  const recorded = new Map(dataset?.buckets.map((bucket) => [bucket.key, bucket]) ?? []);
  const keys = statisticsCalendar(result?.query, [...recorded.keys()]);
  const data = buildStatisticsChartData(
    dataset
      ? {
          ...dataset,
          buckets: keys.map(
            (key) =>
              recorded.get(key) ?? {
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
              }
          )
        }
      : null,
    result?.currency ?? "EUR"
  );
  const currency = result?.currency ?? "EUR";
  const money = (value: number) =>
    new Intl.NumberFormat(language, { style: "currency", currency }).format(value / MONEY_MICROS_PER_UNIT);
  const volume = (value: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(value) + " ml";
  const premixes: StatisticsSeries[] = [
    {
      key: "__total",
      label: text("total"),
      color: "var(--stats-total)",
      dashed: true,
      values: data.keys.map((_, index) =>
        data.premix.recipes.reduce(
          (sum, recipe) =>
            sum +
            (preferences.hiddenPremixes.includes(`recipe:${recipe.recipeId}`)
              ? 0
              : (recipe.values[index] ?? 0)),
          0
        )
      )
    },
    ...data.premix.recipes.map((recipe) => ({
      key: `recipe:${recipe.recipeId}`,
      label: recipe.recipeName,
      color: premixColor(recipe.recipeId),
      values: recipe.values
    }))
  ];
  const incomplete = data.cost.points.some(
    (point) => point.status === "partial" || point.status === "unknown"
  );
  const purchases = new Map(result?.analysis.purchases.map((row) => [row.key, row.costs]) ?? []);
  const costs = new Map(data.keys.map((key, i) => [key, data.cost.points[i]!]));
  const costKeys = statisticsCalendar(
    result?.query,
    Array.from(new Set([...data.keys, ...purchases.keys()])).sort()
  );
  const costChoices: StatisticsSeries[] = [
    {
      key: "mixing",
      label: text(incomplete ? "knownMixingCost" : "mixingCost"),
      color: "var(--stats-vg)",
      values: costKeys.map((key) => costs.get(key)?.micros ?? null),
      valueLabels: costKeys.map((key) => {
        const p = costs.get(key);
        return !p || p.status === "none"
          ? text("noValue")
          : p.micros === null
            ? text("unknownCost")
            : p.status === "partial"
              ? text("partialCost", { value: money(p.micros) })
              : money(p.micros);
      })
    },
    {
      key: "purchases",
      label: text("purchases"),
      color: "var(--stats-pg)",
      values: costKeys.map((key) =>
        purchases.get(key)?.knownCount ? purchases.get(key)!.knownMicros : null
      ),
      valueLabels: costKeys.map((key) => {
        const p = purchases.get(key);
        return !p
          ? text("noValue")
          : !p.knownCount
            ? text("unknownCost")
            : p.unknownCount
              ? text("partialCost", { value: money(p.knownMicros) })
              : money(p.knownMicros);
      })
    }
  ];
  return {
    labels: data.keys.map((key) =>
      statisticsBucketLabel(key, result?.query.granularity ?? "month", language)
    ),
    consumption: consumptionMeta(text)
      .filter((meta) => preferences.consumption[meta.key])
      .map((meta) => ({ ...meta, values: data.consumption[meta.key] })),
    consumptionChoices: consumptionMeta(text).map((meta) => ({
      ...meta,
      values: data.consumption[meta.key]
    })),
    premixChoices: premixes,
    premix: premixes.filter((series) => !preferences.hiddenPremixes.includes(series.key)),
    hasConsumption: data.consumption.total.some((value) => value > 0),
    hasPremix: data.premix.recipes.length > 0,
    hasCosts: data.cost.points.some((point) => point.status !== "none") || purchases.size > 0,
    costChoices,
    costLabels: costKeys.map((key) =>
      statisticsBucketLabel(key, result?.query.granularity ?? "month", language)
    ),
    incomplete,
    volume,
    money,
    cost: [
      {
        key: "mixing",
        label: text(incomplete ? "knownMixingCost" : "mixingCost"),
        color: "var(--stats-vg)",
        values: data.cost.mixingMicros,
        valueLabels: data.cost.points.map((point) =>
          point.micros === null
            ? text(point.status === "unknown" ? "unknownCost" : "noValue")
            : point.status === "partial"
              ? text("partialCost", { value: money(point.micros) })
              : money(point.micros)
        )
      }
    ]
  };
}
export function lineSegments(values: Array<number | null>) {
  const segments: Array<Array<{ index: number; value: number }>> = [];
  let segment: Array<{ index: number; value: number }> | null = null;
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) {
      segment = null;
      return;
    }
    if (!segment) {
      segment = [];
      segments.push(segment);
    }
    segment.push({ index, value });
  });
  return segments;
}
