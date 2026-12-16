import { currencySchema } from "../zod-helpers";
import { flavorAnalysisSchema } from "./flavor-analysis-contract";
import { z } from "zod";

const quantity = z.number().finite().nonnegative();
const count = z.number().int().nonnegative();
const name = z.string().max(2048);
export const statisticsMoneySchema = z
  .object({
    knownMicros: quantity,
    knownCount: count,
    unknownCount: count
  })
  .strict();
export const statisticsSummarySchema = z
  .object({
    liquidMl: quantity,
    premixMl: quantity,
    liquidBatches: count,
    premixBatches: count,
    untrackedBatches: count,
    mixing: statisticsMoneySchema,
    purchases: statisticsMoneySchema,
    pricedLiquidMl: quantity,
    pricedLiquidMicros: quantity,
    unpricedLiquidBatches: count,
    otherCurrencies: z.array(currencySchema).max(currencySchema.options.length - 1)
  })
  .strict();
export const statisticsAnalysisSchema = z
  .object({
    summary: statisticsSummarySchema,
    flavors: flavorAnalysisSchema.nullable(),
    ingredients: z
      .array(
        z
          .object({
            id: z.string().max(260),
            name,
            manufacturer: name,
            kind: name,
            ml: quantity,
            costs: statisticsMoneySchema
          })
          .strict()
      )
      .max(5000),
    recipes: z
      .array(
        z
          .object({
            id: z.string().max(260),
            name,
            kind: z.enum(["recipe", "premix"]),
            batches: count,
            ml: quantity
          })
          .strict()
      )
      .max(5000),
    truncated: z.boolean(),
    purchases: z
      .array(z.object({ key: z.string().max(10), costs: statisticsMoneySchema }).strict())
      .max(100000),
    ingredientTrend: z.array(z.object({ key: z.string().max(10), ml: quantity }).strict()).max(100000),
    ingredientId: z.string().max(260).nullable(),
    stock: z
      .object({
        asOf: z.string().max(10),
        currency: currencySchema,
        ml: quantity,
        costs: statisticsMoneySchema
      })
      .strict()
  })
  .strict();
export type StatisticsMoney = z.infer<typeof statisticsMoneySchema>;
export type StatisticsSummary = z.infer<typeof statisticsSummarySchema>;
export type StatisticsAnalysis = z.infer<typeof statisticsAnalysisSchema>;
