import { currencySchema } from "../zod-helpers";
import { productionPackageSchema } from "./output-package-contract";
import { calculationSourcesSchema } from "./calculation-composition";
import { z } from "zod";
import { recipeLineSchema, recipeRowSchema, recipeWriteRowSchema } from "../contracts/recipe-records";

export const recipeDetailSchema = z
  .object({ recipe: recipeRowSchema, lines: recipeLineSchema.array() })
  .strict();
export const recordIdSchema = z.object({ id: z.string().trim().min(1).max(260) }).strict();
export const calculatorContextSchema = z
  .object({
    currency: currencySchema,
    inventoryAutomationEnabled: z.boolean(),
    recipePackageManagementEnabled: z.boolean()
  })
  .strict();
export const calculationSaveSchema = z
  .object({
    operationId: z.uuid(),
    recipe: recipeWriteRowSchema,
    lines: recipeLineSchema.array().max(5000),
    sourceCompositions: calculationSourcesSchema,
    intent: z.literal("produce-premix").optional(),
    fromStock: z.boolean(),
    startSteeping: z.boolean(),
    outputPackage: productionPackageSchema.nullable().default(null)
  })
  .strict()
  .superRefine((request, context) => {
    if (request.lines.some((line) => line.recipe_id !== request.recipe.id)) {
      context.addIssue({ code: "custom", path: ["lines"], message: "Recipe identifiers must match." });
    }
  });
export const calculationSavedSchema = z
  .object({
    detail: recipeDetailSchema,
    producedMl: z.number().finite().nonnegative()
  })
  .strict();
export type CalculationSaved = z.infer<typeof calculationSavedSchema>;
export type CalculationSave = z.infer<typeof calculationSaveSchema>;
export type CalculatorContext = z.infer<typeof calculatorContextSchema>;
export const recipeRenameSchema = z
  .object({
    id: z.string().min(1).max(260),
    expectedRevision: z.number().int().nonnegative(),
    name: z.string().trim().min(1).max(200)
  })
  .strict();
export const recipeRatingSchema = z
  .object({
    ids: z.array(z.string().min(1).max(260)).min(1).max(5000),
    rating: z.number().finite().min(0).max(5)
  })
  .strict();
