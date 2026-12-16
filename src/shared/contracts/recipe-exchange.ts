import { z } from "zod";
import type { RecipeLineRow, RecipeRow } from "../types";
import { recipeLineSchema, recipeWriteRowSchema } from "./recipe-records";

export const recipeExportLineSchema = z
  .object({
    index: z.number().int().nonnegative(),
    ingredientId: z.string().min(1),
    kind: z.string(),
    manufacturer: z.string(),
    name: z.string(),
    percent: z.number().finite(),
    nicMgPerMl: z.number().finite(),
    pgPct: z.number().finite(),
    vgPct: z.number().finite(),
    ml: z.number().finite(),
    grams: z.number().finite()
  })
  .strict();

export const recipeExportPayloadSchema = z
  .object({
    formatVersion: z.literal(1),
    appVersion: z.string().min(1),
    exportedAt: z.string().min(1),
    recipe: z
      .object({
        id: z.string().min(1),
        name: z.string().min(1),
        isPreMix: z.boolean(),
        rating: z.number().finite().min(0).max(5).optional(),
        steepDays: z.number().int().min(0).nullable().optional(),
        steeping: z
          .object({
            alarmEnabled: z.boolean().optional(),
            mixedAt: z.string().min(1).nullable().optional()
          })
          .strict()
          .optional(),
        tags: z.array(z.string()).max(64).optional(),
        notes: z.string().nullable().optional()
      })
      .strict(),
    target: z
      .object({
        pgDensity: z.number().finite().min(0.2).max(3).optional(),
        vgDensity: z.number().finite().min(0.2).max(3).optional(),
        totalMl: z.number().finite().optional(),
        targetNicMgPerMl: z.number().finite().optional(),
        targetPgPct: z.number().finite().optional(),
        targetVgPct: z.number().finite().optional(),
        nicBaseOnlyMode: z.boolean().optional(),
        vpgOnlyMode: z.boolean().optional(),
        nicBaseStrength: z.number().finite().optional(),
        nicPgPct: z.number().finite().optional(),
        nicVgPct: z.number().finite().optional(),
        precedence: z.enum(["PG", "VG"]).optional(),
        allowNicInPreMix: z.boolean().optional(),
        selectedPgIngredientId: z.string().min(1).optional(),
        selectedVgIngredientId: z.string().min(1).optional(),
        selectedNicIngredientId: z.string().min(1).optional(),
        selectedVpgIngredientId: z.string().min(1).optional()
      })
      .strict(),
    lines: z.array(recipeExportLineSchema).max(5000),
    summary: z
      .array(
        z
          .object({
            label: z.string(),
            value: z.string(),
            tone: z.enum(["base", "accent", "warn"]).optional()
          })
          .strict()
      )
      .max(500)
      .optional(),
    warnings: z.array(z.string()).max(500).optional()
  })
  .strict();

export const recipeShareLineSchema = z
  .object({
    manufacturer: z.string().max(256),
    name: z.string().trim().min(1).max(512),
    percent: z.number().finite().min(0).max(100)
  })
  .strict();

export const recipeSharePayloadSchema = z
  .object({
    formatVersion: z.literal(3),
    documentType: z.literal("vapicore-recipe"),
    appVersion: z.string().min(1),
    exportedAt: z.string().min(1),
    recipe: z
      .object({
        name: z.string().trim().min(1).max(512),
        steepDays: z.number().int().min(0).nullable().optional(),
        notes: z.string().max(200_000).nullable().optional()
      })
      .strict(),
    lines: z.array(recipeShareLineSchema).max(5000)
  })
  .strict();

export const recipeArchivePayloadSchema = z
  .object({
    formatVersion: z.literal(2),
    documentType: z.literal("vapicore-recipe-archive"),
    appVersion: z.string().min(1),
    exportedAt: z.string().min(1),
    exchange: recipeExportPayloadSchema,
    database: z
      .object({
        recipe: recipeWriteRowSchema,
        lines: z.array(recipeLineSchema).max(5000)
      })
      .strict()
  })
  .strict()
  .superRefine((document, context) => {
    for (const [index, line] of document.database.lines.entries()) {
      if (line.recipe_id !== document.database.recipe.id) {
        context.addIssue({
          code: "custom",
          path: ["database", "lines", index, "recipe_id"],
          message: "Recipe line does not belong to the archived recipe."
        });
      }
    }
    if (document.exchange.recipe.id !== document.database.recipe.id) {
      context.addIssue({
        code: "custom",
        path: ["exchange", "recipe", "id"],
        message: "Exchange payload and database snapshot use different recipe IDs."
      });
    }
  });

export const recipeImportPayloadSchema = z.union([
  recipeSharePayloadSchema,
  recipeArchivePayloadSchema,
  recipeExportPayloadSchema
]);
export const recipeFileImportResultSchema = z.union([
  recipeImportPayloadSchema,
  z.array(recipeImportPayloadSchema).max(5000)
]);

export type RecipeExportLine = z.infer<typeof recipeExportLineSchema>;
export type RecipeExportPayload = z.infer<typeof recipeExportPayloadSchema>;
export type RecipeSharePayload = z.infer<typeof recipeSharePayloadSchema>;
type ParsedRecipeArchivePayload = z.infer<typeof recipeArchivePayloadSchema>;
export type RecipeArchivePayload = Omit<ParsedRecipeArchivePayload, "database"> & {
  database: {
    recipe: RecipeRow;
    lines: RecipeLineRow[];
  };
};
export type RecipeImportPayload = RecipeSharePayload | RecipeExportPayload | RecipeArchivePayload;
export type RecipeFileImportResult = RecipeImportPayload | RecipeImportPayload[];

const formatValidationIssues = (issues: readonly z.core.$ZodIssue[]) =>
  issues
    .slice(0, 8)
    .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("; ");

export const parseRecipeExportPayload = (payload: unknown, label = "Recipe data"): RecipeExportPayload => {
  const parsed = recipeExportPayloadSchema.safeParse(payload);
  if (parsed.success) return parsed.data;
  throw new Error(`${label}: invalid format (${formatValidationIssues(parsed.error.issues)}).`);
};

export const parseRecipeSharePayload = (payload: unknown, label = "Recipe data"): RecipeSharePayload => {
  const parsed = recipeSharePayloadSchema.safeParse(payload);
  if (parsed.success) return parsed.data;
  throw new Error(`${label}: invalid format (${formatValidationIssues(parsed.error.issues)}).`);
};

export const parseRecipeImportPayload = (payload: unknown, label = "Recipe data"): RecipeImportPayload => {
  const parsed = recipeImportPayloadSchema.safeParse(payload);
  if (parsed.success) return parsed.data;
  throw new Error(`${label}: invalid format (${formatValidationIssues(parsed.error.issues)}).`);
};
