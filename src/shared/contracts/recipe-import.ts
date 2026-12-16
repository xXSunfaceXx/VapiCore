import { z } from "zod";
import { recipeWriteRowSchema } from "./recipe-records";
import { recipeShareLineSchema } from "./recipe-exchange";
import type { RecipeRow } from "../types";

export const recipeImportCommandSchema = z
  .object({
    recipe: recipeWriteRowSchema,
    flavors: z.array(recipeShareLineSchema).min(1).max(5000),
    missingMode: z.enum(["recipe-only", "wishlist", "add-to-stash"]),
    flavorActions: z
      .object({
        index: z.number().int().min(0).max(4999),
        stash: z.boolean(),
        wishlist: z.boolean()
      })
      .strict()
      .array()
      .max(5000)
      .refine((actions) => new Set(actions.map((action) => action.index)).size === actions.length)
      .optional(),
    flavorDensity: z.number().finite().min(0.2).max(3)
  })
  .strict();

export type RecipeImportCommand = Omit<z.infer<typeof recipeImportCommandSchema>, "recipe"> & {
  recipe: RecipeRow;
};
