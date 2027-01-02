import { z } from "zod";
import { mixSourceOptionsSchema, ingredientKindSchema } from "../contracts/ipc-responses";
import { currencySchema, nonNegativeNumberSchema, percentageSchema } from "../zod-helpers";
import { recipeDetailSchema } from "./calculator-contract";
import { outputPackageSchema, outputPackageContextSchema } from "./output-package-contract";

const optionalId = z.string().trim().min(1).max(260).nullable();
const sourcesSchema = z
  .object({
    selectedPgIngredientId: optionalId,
    selectedVgIngredientId: optionalId,
    selectedVpgIngredientId: optionalId,
    selectedNicIngredientId: optionalId,
    nicBaseOnlyMode: z.boolean(),
    vpgOnlyMode: z.boolean(),
    targetPgPct: percentageSchema,
    targetVgPct: percentageSchema,
    targetNicMgMl: nonNegativeNumberSchema
  })
  .strict()
  .refine((sources) => !(sources.nicBaseOnlyMode && sources.vpgOnlyMode));
export type RecipeRemixSources = z.infer<typeof sourcesSchema>;

export const recipeRemixContextSchema = z
  .object({
    detail: recipeDetailSchema,
    inventoryAutomationEnabled: z.boolean(),
    output: outputPackageContextSchema,
    sources: sourcesSchema,
    options: mixSourceOptionsSchema
  })
  .strict();

const common = {
  recipeId: z.string().trim().min(1).max(260),
  expectedRevision: z.number().int().nonnegative(),
  amountMl: z.number().finite().min(0.001).max(1_000_000),
  fromStock: z.boolean()
};
const token = z.string().regex(/^[a-f0-9]{64}$/);
const missingFlavorSchema = z
  .object({
    ingredientId: z.string().min(1).max(260),
    name: z.string(),
    manufacturer: z.string(),
    catalog: z.boolean(),
    availableMl: nonNegativeNumberSchema.nullable(),
    shortfallMl: nonNegativeNumberSchema.nullable()
  })
  .strict();
export type MissingFlavor = z.infer<typeof missingFlavorSchema>;
export const recipeRemixPreviewInputSchema = z.object({ ...common, sources: sourcesSchema }).strict();
export const recipeRemixPreviewSchema = z
  .object({
    previewToken: token,
    targetMl: nonNegativeNumberSchema,
    totalGrams: nonNegativeNumberSchema.nullable(),
    achievedPgPct: nonNegativeNumberSchema,
    achievedVgPct: nonNegativeNumberSchema,
    achievedNicMgMl: nonNegativeNumberSchema,
    costMicros: nonNegativeNumberSchema.int(),
    costComplete: z.boolean(),
    currency: currencySchema,
    canCommit: z.boolean(),
    missingFlavors: missingFlavorSchema.array().max(5000).optional(),
    components: z
      .array(
        z
          .object({
            key: z.string(),
            kind: ingredientKindSchema,
            name: z.string(),
            manufacturer: z.string(),
            percent: nonNegativeNumberSchema,
            ml: nonNegativeNumberSchema,
            grams: nonNegativeNumberSchema.nullable()
          })
          .strict()
      )
      .max(5004),
    shortages: z
      .array(
        z
          .object({
            requirementKey: z.string().optional(),
            ingredientId: optionalId,
            ingredientName: z.string(),
            manufacturer: z.string(),
            requiredMl: nonNegativeNumberSchema,
            availableMl: nonNegativeNumberSchema.nullable(),
            shortfallMl: nonNegativeNumberSchema,
            reason: z.enum(["missing-selection", "missing-stock", "insufficient-stock"])
          })
          .strict()
      )
      .max(5004),
    errors: z.array(z.string()).max(500)
  })
  .strict();
export type RecipeRemixPreview = z.infer<typeof recipeRemixPreviewSchema>;
export const recipeRemixCommandSchema = z
  .object({
    operationId: z.uuid(),
    ...common,
    sources: sourcesSchema.optional(),
    previewToken: token.optional(),
    startSteeping: z.boolean(),
    outputPackage: outputPackageSchema.nullable()
  })
  .strict()
  .refine((command) => Boolean(command.sources) === Boolean(command.previewToken))
  .refine(
    (command) =>
      !command.outputPackage || Math.abs(command.outputPackage.amount_ml - command.amountMl) <= 0.0005
  );
export const recipeRemixResultSchema = z.object({ producedMl: z.number().finite().positive() }).strict();
export type RecipeRemixCommand = z.infer<typeof recipeRemixCommandSchema>;
