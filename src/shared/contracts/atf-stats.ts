import { z } from "zod";
import type { AtfFlavorStats, AtfIngredientSummary } from "../types";

export const ATF_MAX_PERCENT = 100;
export const ATF_MAX_SERIES_POINTS = 2000;
export const ATF_MAX_CHART_TICKS = 50;

export const atfUsagePointSchema = z
  .object({
    percent: z.number().finite().min(0).max(ATF_MAX_PERCENT),
    recipes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
  })
  .strict();

export const atfUsageSeriesSchema = z.array(atfUsagePointSchema).max(ATF_MAX_SERIES_POINTS);

export const atfFlavorStatsSchema: z.ZodType<AtfFlavorStats> = z
  .object({
    sourceUrl: z.string().trim().min(1),
    fetchedAt: z.string().trim().min(1),
    flavorId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    flavorName: z.string().trim().min(1),
    flavorSlug: z.string().trim().min(1),
    vendorName: z.string().nullable(),
    vendorAbbr: z.string().nullable(),
    recipes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    averagePercent: z.number().finite().min(0).max(ATF_MAX_PERCENT),
    recMinPercent: z.number().finite().min(0).max(ATF_MAX_PERCENT),
    recMaxPercent: z.number().finite().min(0).max(ATF_MAX_PERCENT),
    usage: z
      .object({ total: atfUsageSeriesSchema, public: atfUsageSeriesSchema, private: atfUsageSeriesSchema })
      .strict()
  })
  .strict();

export const atfIngredientSummarySchema: z.ZodType<AtfIngredientSummary> = z
  .object({
    flavorId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    flavorSlug: z.string().trim().min(1).max(512),
    flavorName: z.string().trim().min(1).max(512),
    vendorName: z.string().max(256).nullable(),
    vendorAbbr: z.string().max(256).nullable(),
    fetchedAt: z.string().datetime({ offset: true }).max(64),
    averagePercent: z.number().finite().min(0).max(ATF_MAX_PERCENT),
    recMinPercent: z.number().finite().min(0).max(ATF_MAX_PERCENT),
    recMaxPercent: z.number().finite().min(0).max(ATF_MAX_PERCENT)
  })
  .strict()
  .refine((summary) => summary.recMinPercent <= summary.recMaxPercent);
