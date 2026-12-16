import { z } from "zod";
import type {
  PremixMixPreview,
  PremixMixResult,
  PremixMixSetup,
  RecordRecipeMixResult,
  StatisticsDataset
} from "../types";
import { currencySchema, nonNegativeNumberSchema, percentageSchema } from "../zod-helpers";

export const ingredientKindSchema = z.enum(["Flavor", "Nicotine", "Other", "PG", "VG"]);
const requiredIdSchema = z.string().trim().min(1);

const statisticsCostValuesSchema = z
  .object({
    mixingMicros: z.number().int().nonnegative().safe(),
    knownComponentCount: z.number().int().nonnegative(),
    unknownComponentCount: z.number().int().nonnegative()
  })
  .strict();

const statisticsBucketSchema = z
  .object({
    key: z.string().regex(/^\d{4}-\d{2}(?:-\d{2})?$/),
    consumption: z
      .object({
        flavorMl: nonNegativeNumberSchema,
        nicotineMl: nonNegativeNumberSchema,
        pgMl: nonNegativeNumberSchema,
        vgMl: nonNegativeNumberSchema,
        vpgMl: nonNegativeNumberSchema,
        premixMl: nonNegativeNumberSchema,
        totalMl: nonNegativeNumberSchema
      })
      .strict(),
    premixes: z
      .array(
        z
          .object({
            recipeId: requiredIdSchema,
            recipeName: z.string().trim().min(1),
            ml: nonNegativeNumberSchema
          })
          .strict()
      )
      .max(100_000),
    costsByCurrency: z.partialRecord(currencySchema, statisticsCostValuesSchema)
  })
  .strict();

export const statisticsDatasetSchema: z.ZodType<StatisticsDataset> = z
  .object({
    buckets: z.array(statisticsBucketSchema).max(100_000),
    minDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    maxDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hasUnknownCostData: z.boolean(),
    complete: z.literal(true),
    sourceRows: z
      .object({
        mixBatches: z.number().int().nonnegative(),
        mixComponents: z.number().int().nonnegative(),
        legacyPremixEvents: z.number().int().nonnegative()
      })
      .strict()
  })
  .strict();

const ingredientStockUpdateSchema = z
  .object({
    ingredientId: requiredIdSchema,
    expectedStockMl: nonNegativeNumberSchema,
    stockMl: nonNegativeNumberSchema
  })
  .strict();

export const recordRecipeMixResultSchema: z.ZodType<RecordRecipeMixResult> = z
  .object({
    recipeRevision: z.number().int().nonnegative().optional(),
    recipeId: requiredIdSchema,
    mixedAt: z.string().trim().min(1),
    calculationBatchMl: nonNegativeNumberSchema,
    producedBatchMl: nonNegativeNumberSchema,
    addToStockMl: nonNegativeNumberSchema,
    ingredientStockUpdates: z.array(ingredientStockUpdateSchema).max(5000),
    batchId: requiredIdSchema,
    totalCostMicros: z.number().int().nonnegative(),
    currency: currencySchema,
    costComplete: z.boolean()
  })
  .strict();

const premixMixIngredientOptionSchema = z
  .object({
    id: requiredIdSchema,
    name: z.string(),
    manufacturer: z.string(),
    kind: ingredientKindSchema,
    stockMl: nonNegativeNumberSchema.nullable(),
    nicStrengthMgMl: nonNegativeNumberSchema.nullable(),
    pgPct: percentageSchema,
    vgPct: percentageSchema
  })
  .strict();

export const mixSourceOptionsSchema = z
  .object({
    pg: z.array(premixMixIngredientOptionSchema).max(5000),
    vg: z.array(premixMixIngredientOptionSchema).max(5000),
    vpg: z.array(premixMixIngredientOptionSchema).max(5000),
    nicotine: z.array(premixMixIngredientOptionSchema).max(5000)
  })
  .strict();

export const premixMixSetupSchema: z.ZodType<PremixMixSetup> = z
  .object({
    recipeId: requiredIdSchema,
    recipeName: z.string(),
    premixStockMl: nonNegativeNumberSchema.nullable(),
    defaults: z
      .object({
        targetMl: nonNegativeNumberSchema,
        targetNicMgMl: nonNegativeNumberSchema,
        targetPgPct: percentageSchema,
        targetVgPct: percentageSchema,
        nicBaseOnlyMode: z.boolean(),
        selectedPgIngredientId: requiredIdSchema.nullable(),
        selectedVgIngredientId: requiredIdSchema.nullable(),
        selectedVpgIngredientId: requiredIdSchema.nullable(),
        selectedNicIngredientId: requiredIdSchema.nullable()
      })
      .strict(),
    options: mixSourceOptionsSchema
  })
  .strict();

const premixMixRequirementSchema = z
  .object({
    key: z.enum(["premix", "nicotine", "pg", "vg", "vpg"]),
    itemId: requiredIdSchema.nullable(),
    name: z.string(),
    manufacturer: z.string(),
    requiredMl: nonNegativeNumberSchema,
    availableMl: nonNegativeNumberSchema.nullable(),
    shortfallMl: nonNegativeNumberSchema
  })
  .strict();

const premixMixComponentSchema = z
  .object({
    key: z.enum(["premix", "nicotine", "pg", "vg", "vpg"]),
    name: z.string(),
    manufacturer: z.string(),
    percent: nonNegativeNumberSchema,
    ml: nonNegativeNumberSchema,
    grams: nonNegativeNumberSchema
  })
  .strict();

const premixMixPreviewShape = {
  previewToken: z.string().regex(/^[a-f0-9]{64}$/),
  recipeId: requiredIdSchema,
  recipeName: z.string(),
  flavorPercent: nonNegativeNumberSchema,
  requiredPremixMl: nonNegativeNumberSchema,
  requiredPremixGrams: nonNegativeNumberSchema,
  targetMl: nonNegativeNumberSchema,
  achievedNicMgMl: nonNegativeNumberSchema,
  achievedPgPct: percentageSchema,
  achievedVgPct: percentageSchema,
  totalGrams: nonNegativeNumberSchema,
  stockBeforeMl: nonNegativeNumberSchema,
  stockAfterMl: nonNegativeNumberSchema,
  components: z.array(premixMixComponentSchema).max(5000),
  shortages: z.array(premixMixRequirementSchema).max(5000),
  errors: z.array(z.string()).max(500),
  canCommit: z.boolean(),
  costMicros: z.number().int().nonnegative(),
  currency: currencySchema,
  costComplete: z.boolean()
} as const;

export const premixMixPreviewSchema: z.ZodType<PremixMixPreview> = z.object(premixMixPreviewShape).strict();

export const premixMixResultSchema: z.ZodType<PremixMixResult> = z
  .object({
    ...premixMixPreviewShape,
    batchId: requiredIdSchema,
    mixedAt: z.string().trim().min(1)
  })
  .strict();
