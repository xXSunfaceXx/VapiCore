import { z } from "zod";
import { atfFlavorStatsSchema, atfUsageSeriesSchema } from "../contracts/atf-stats";
import { atfFlavorSlugFromUrl, atfStatsMatchIngredient } from "../atf-identity";
import type { IngredientRow } from "../types";
import { recordIdSchema } from "./calculator-contract";

export const ATF_USAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const atfUsageFaultSchema = z.enum([
  "ATF_USAGE_MISSING",
  "ATF_USAGE_CHANGED",
  "ATF_USAGE_CANCELLED",
  "ATF_USAGE_OFFLINE",
  "ATF_USAGE_TIMEOUT",
  "ATF_USAGE_TRANSPORT",
  "ATF_USAGE_RATE_LIMIT",
  "ATF_USAGE_INVALID",
  "ATF_USAGE_FAILED"
]);
export type AtfUsageFault = z.infer<typeof atfUsageFaultSchema>;
export const atfUsageRequestSchema = z
  .object({
    ingredientId: recordIdSchema.shape.id,
    requestId: z.uuid(),
    refresh: z.boolean().optional()
  })
  .strict();
export const atfUsageCancelSchema = z.object({ requestId: z.uuid() }).strict();
export const boundedAtfStatsSchema = atfFlavorStatsSchema.refine(
  (stats) =>
    stats.sourceUrl.length <= 2048 &&
    stats.flavorName.length <= 512 &&
    stats.flavorSlug.length <= 512 &&
    (stats.vendorName?.length ?? 0) <= 256 &&
    (stats.vendorAbbr?.length ?? 0) <= 256 &&
    stats.fetchedAt.length <= 64 &&
    Number.isFinite(Date.parse(stats.fetchedAt)) &&
    atfFlavorSlugFromUrl(stats.sourceUrl) === stats.flavorSlug.toLowerCase() &&
    stats.recMinPercent <= stats.recMaxPercent
);
export const atfUsageResultSchema = z
  .object({
    ingredientId: recordIdSchema.shape.id,
    stats: boundedAtfStatsSchema,
    updatedAt: z.iso.datetime().nullable(),
    source: z.enum(["cache", "network"]),
    stale: z.boolean(),
    notice: atfUsageFaultSchema.nullable()
  })
  .strict()
  .refine((result) => result.source !== "network" || (!result.stale && result.notice === null));
export type AtfUsageRequest = z.infer<typeof atfUsageRequestSchema>;
export type AtfUsageResult = z.infer<typeof atfUsageResultSchema>;

export const hasAtfUsagePoints = (stats: AtfUsageResult["stats"] | null) =>
  Boolean(stats && Object.values(stats.usage).some((series) => series.some((point) => point.recipes > 0)));

/** Empty statistics never hide an existing distribution. Future dates cannot pin a cache forever. */
export function preferredAtfStatistics(...candidates: (AtfUsageResult["stats"] | null)[]) {
  const timestamp = (stats: AtfUsageResult["stats"]) => {
    const value = Date.parse(stats.fetchedAt);
    return value <= Date.now() ? value : -Infinity;
  };
  return candidates.reduce<AtfUsageResult["stats"] | null>((best, stats) => {
    if (!stats) return best;
    if (!best) return stats;
    if (hasAtfUsagePoints(stats) !== hasAtfUsagePoints(best)) return hasAtfUsagePoints(stats) ? stats : best;
    return timestamp(stats) > timestamp(best) ? stats : best;
  }, null);
}

export function readAtfUsageCache(ingredient: IngredientRow) {
  const raw = ingredient.atf_stats_json;
  if (ingredient.kind !== "Flavor" || !raw || raw.length > 2 * 1024 * 1024) return null;
  try {
    const parsed = boundedAtfStatsSchema.safeParse(JSON.parse(raw));
    return parsed.success && atfStatsMatchIngredient(ingredient, parsed.data) ? parsed.data : null;
  } catch {
    return null;
  }
}

export const ingredientCurveSettingSchema = recordIdSchema.extend({ enabled: z.boolean() }).strict();
export const ingredientCurveResultSchema = z
  .object({
    name: z.string(),
    manufacturer: z.string(),
    hasAtf: z.boolean(),
    enabled: z.boolean(),
    distribution: z
      .object({
        recipes: z.number().int().nonnegative(),
        average: z.number().min(0).max(100),
        points: atfUsageSeriesSchema
      })
      .strict()
      .nullable()
  })
  .strict();
export type IngredientCurveResult = z.infer<typeof ingredientCurveResultSchema>;
