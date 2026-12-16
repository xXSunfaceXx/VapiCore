import { z } from "zod";
import { ratingFilterSchema } from "./list-state-contract";

const id = z.string().min(1).max(260);
const name = z.string().max(2048);
const rating = z.number().finite().min(0).max(5);
const count = z.number().int().nonnegative();
export const flavorAnalysisSelectionSchema = z
  .object({
    view: z.enum(["pairs", "flavors"]).default("pairs"),
    recipeRating: ratingFilterSchema.default(""),
    ingredientId: id.nullable().default(null),
    sort: z.enum(["name", "recipes", "average", "unrated"]).default("recipes"),
    direction: z.union([z.literal(1), z.literal(-1)]).default(-1),
    selectedIds: z.array(id).max(2).default([])
  })
  .strict()
  .refine(
    (value) =>
      value.selectedIds.length === 0 ||
      (value.selectedIds.length === (value.view === "pairs" ? 2 : 1) &&
        new Set(value.selectedIds).size === value.selectedIds.length)
  );
const flavor = z.object({ id, name, manufacturer: name }).strict();
export const flavorAnalysisSchema = z
  .object({
    selection: flavorAnalysisSelectionSchema,
    flavors: z.array(flavor).max(5000),
    rows: z
      .array(
        z
          .object({
            id: z.string().max(1200),
            flavors: z.array(flavor).min(1).max(2),
            recipes: count,
            rated: count,
            unrated: count,
            average: rating.nullable()
          })
          .strict()
      )
      .max(5000),
    recipes: z.array(z.object({ id, name, rating }).strict()).max(5000),
    truncated: z.boolean()
  })
  .strict();
export type FlavorAnalysisSelection = z.infer<typeof flavorAnalysisSelectionSchema>;
export type FlavorAnalysis = z.infer<typeof flavorAnalysisSchema>;
export const defaultFlavorAnalysisSelection = (): FlavorAnalysisSelection =>
  flavorAnalysisSelectionSchema.parse({});
