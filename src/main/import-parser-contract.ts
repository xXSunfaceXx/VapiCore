import { z } from "zod";
import { ingredientWriteRowSchema } from "../shared/contracts/database-records";
import { recipeFileImportResultSchema, recipeSharePayloadSchema } from "../shared/contracts/recipe-exchange";
import type { ImportParserResults, ImportParserTask } from "./import-parser-task";
import { MAX_IMPORT_ROWS } from "./import-limits";
import { importTemplateIngredientMetadataSchema } from "../shared/application/import-template";

const optionalNumber = z.number().finite().nonnegative().nullable();
const candidateSchema = z
  .object({
    source: z.enum(["ATF", "ELR", "VCC"]),
    sourceId: z.string().nullable(),
    name: z.string().trim().min(1),
    manufacturer: z.string().trim().min(1),
    url: z.string().nullable(),
    density_g_ml: optionalNumber,
    purchase_cost: optionalNumber,
    purchase_volume_ml: optionalNumber,
    cost_per_ml: optionalNumber,
    stock_ml: optionalNumber,
    notes: z.string().nullable(),
    is_stashed: z.union([z.literal(0), z.literal(1)])
  })
  .strict();

const summarySchema = z.object({
  total: z.number().int().min(0).max(MAX_IMPORT_ROWS),
  skipped: z.number().int().nonnegative()
});
const ingredientResult = summarySchema
  .extend({ rows: z.array(ingredientWriteRowSchema).max(MAX_IMPORT_ROWS) })
  .strict();
const externalResult = summarySchema.extend({ rows: z.array(candidateSchema).max(MAX_IMPORT_ROWS) }).strict();

const ignoredColumnsSchema = z.string().max(512).array().max(256);
const templateIngredientsResult = ingredientResult
  .extend({
    ignoredColumns: ignoredColumnsSchema,
    metadata: z.array(importTemplateIngredientMetadataSchema).max(MAX_IMPORT_ROWS).optional()
  })
  .strict()
  .refine(
    (value) =>
      !value.metadata ||
      (value.metadata.length === value.rows.length &&
        new Set(value.metadata.map((row) => row.rowIndex)).size === value.rows.length &&
        value.metadata.every((row) => row.rowIndex < value.rows.length))
  );
const templateRecipesResult = z
  .object({
    recipes: recipeSharePayloadSchema.array().max(5000),
    ignoredColumns: ignoredColumnsSchema
  })
  .strict();

export const parseImportParserResult = <Kind extends ImportParserTask["kind"]>(
  kind: Kind,
  result: unknown
): ImportParserResults[Kind] => {
  const schema =
    kind === "stash-template"
      ? templateIngredientsResult
      : kind === "recipe-template"
        ? templateRecipesResult
        : kind === "recipe-file"
          ? recipeFileImportResultSchema
          : kind === "stash-atf"
            ? ingredientResult
            : externalResult;
  const parsed = schema.safeParse(result);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 4)
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Import parser ${kind}: invalid result (${detail}).`);
  }
  if ("rows" in parsed.data && parsed.data.rows.length + parsed.data.skipped !== parsed.data.total) {
    throw new Error(`Import parser ${kind}: invalid result counts.`);
  }
  return parsed.data as ImportParserResults[Kind];
};
