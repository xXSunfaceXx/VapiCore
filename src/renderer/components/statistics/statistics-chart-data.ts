import type { CurrencyCode, StatisticsDataset } from "../../../shared/types";
import { roundTo } from "../../../shared/utils/math";

const roundValues = (values: number[]) => values.map((value) => roundTo(value, 4));

export const buildStatisticsChartData = (dataset: StatisticsDataset | null, currency: CurrencyCode) => {
  const buckets = dataset?.buckets ?? [];
  const keys = buckets.map((bucket) => bucket.key);
  const premixNamesById = new Map<string, string>();
  const premixVolumes = buckets.map((bucket) => {
    const volumes = new Map<string, number>();
    for (const premix of bucket.premixes) {
      const recipeId = String(premix.recipeId ?? "").trim();
      if (!recipeId) continue;
      premixNamesById.set(recipeId, String(premix.recipeName ?? "").trim() || recipeId);
      volumes.set(recipeId, (volumes.get(recipeId) ?? 0) + premix.ml);
    }
    return volumes;
  });
  const premixRecipes = Array.from(premixNamesById, ([recipeId, recipeName]) => ({
    recipeId,
    recipeName,
    values: roundValues(premixVolumes.map((volumes) => volumes.get(recipeId) ?? 0))
  })).sort(
    (left, right) =>
      left.recipeName.localeCompare(right.recipeName, undefined, { sensitivity: "base" }) ||
      left.recipeId.localeCompare(right.recipeId)
  );
  const costPoints = buckets.map((bucket) => {
    const cost = bucket.costsByCurrency[currency];
    const hasKnown = (cost?.knownComponentCount ?? 0) > 0;
    const hasUnknown = (cost?.unknownComponentCount ?? 0) > 0;
    return {
      micros: hasKnown ? (cost?.mixingMicros ?? 0) : null,
      status: hasUnknown ? (hasKnown ? "partial" : "unknown") : hasKnown ? "known" : "none"
    } as const;
  });
  return {
    keys,
    consumption: {
      total: roundValues(buckets.map((bucket) => bucket.consumption.totalMl)),
      flavor: roundValues(buckets.map((bucket) => bucket.consumption.flavorMl)),
      nicotine: roundValues(buckets.map((bucket) => bucket.consumption.nicotineMl)),
      pg: roundValues(buckets.map((bucket) => bucket.consumption.pgMl)),
      vg: roundValues(buckets.map((bucket) => bucket.consumption.vgMl)),
      vpg: roundValues(buckets.map((bucket) => bucket.consumption.vpgMl)),
      premix: roundValues(buckets.map((bucket) => bucket.consumption.premixMl))
    },
    premix: {
      total: roundValues(buckets.map((bucket) => bucket.consumption.premixMl)),
      recipes: premixRecipes
    },
    cost: {
      mixingMicros: costPoints.map((point) => point.micros),
      points: costPoints
    }
  };
};
