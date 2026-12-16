import { currencySchema } from "../zod-helpers";
import { flavorAnalysisSelectionSchema } from "./flavor-analysis-contract";
import { z } from "zod";
import { isStatisticsDate, isStatisticsDateRangeValid } from "../statistics-date-range";
import { statisticsDatasetSchema } from "../contracts/ipc-responses";
import { statisticsAnalysisSchema } from "./statistics-analysis-contract";

const date = z.string().refine(isStatisticsDate).nullable();
export const consumptionKeys = ["total", "flavor", "nicotine", "pg", "vg", "vpg", "premix"] as const;
const range = { fromDate: date, toDate: date };
const validRange = (value: { fromDate: string | null; toDate: string | null }) =>
  isStatisticsDateRangeValid(value.fromDate, value.toDate);
export const statisticsSelectionSchema = z
  .object({
    ...range,
    ingredientId: z.string().min(1).max(260).nullable().optional(),
    currency: currencySchema.optional(),
    flavors: flavorAnalysisSelectionSchema.optional()
  })
  .strict()
  .refine(validRange);
export const resolvedStatisticsQuerySchema = z
  .object({ ...range, granularity: z.enum(["day", "month"]) })
  .strict()
  .refine(validRange);
export const statisticsPreferencesSchema = z
  .object({
    fromDate: date.default(null),
    toDate: date.default(null),
    consumption: z.record(z.enum(consumptionKeys), z.boolean()).default(() => ({
      total: true,
      flavor: true,
      nicotine: true,
      pg: true,
      vg: true,
      vpg: true,
      premix: true
    })),
    hiddenPremixes: z
      .array(z.string().min(1).max(270))
      .max(10001)
      .refine((values) => new Set(values).size === values.length)
      .default([])
  })
  .strict()
  .refine(validRange);
export const statisticsResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("disabled"), reason: z.literal("statistics") }).strict(),
  z
    .object({
      status: z.literal("ready"),
      dataset: statisticsDatasetSchema,
      query: resolvedStatisticsQuerySchema,
      currency: currencySchema,
      analysis: statisticsAnalysisSchema
    })
    .strict()
]);
export type StatisticsSelection = z.infer<typeof statisticsSelectionSchema>;
export const statisticsExportSchema = z
  .object({
    selection: statisticsSelectionSchema,
    language: z.enum(["de", "en", "fr", "es"])
  })
  .strict();
export type StatisticsPreferences = z.infer<typeof statisticsPreferencesSchema>;
export type StatisticsResult = z.infer<typeof statisticsResultSchema>;
export type ReadyStatistics = Extract<StatisticsResult, { status: "ready" }>;
export const statisticsPreferences = (value: { statistics?: StatisticsPreferences }): StatisticsPreferences =>
  value.statistics ?? statisticsPreferencesSchema.parse({});
