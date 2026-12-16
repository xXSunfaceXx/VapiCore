import { z } from "zod";
import type { IngredientRow } from "../types";
import { ingredientCompositionsMatch } from "../ingredient-composition";

export const calculationSourceSchema = z
  .object({
    id: z.string().trim().min(1).max(260),
    kind: z.enum(["Flavor", "Nicotine", "Other", "PG", "VG"]),
    pg_pct: z.number().finite().min(0).max(100),
    vg_pct: z.number().finite().min(0).max(100),
    nic_strength_mg_ml: z.number().finite().nonnegative().nullable(),
    density_g_ml: z.number().finite().positive()
  })
  .strict();
export const calculationSourcesSchema = calculationSourceSchema
  .array()
  .max(5004)
  .refine((sources) => new Set(sources.map((source) => source.id)).size === sources.length);
export type CalculationSource = z.infer<typeof calculationSourceSchema>;
export const calculationSource = (ingredient: IngredientRow): CalculationSource => ({
  id: ingredient.id,
  kind: ingredient.kind,
  pg_pct: ingredient.pg_pct,
  vg_pct: ingredient.vg_pct,
  nic_strength_mg_ml: ingredient.nic_strength_mg_ml,
  density_g_ml: ingredient.density_g_ml
});
export const calculationSourcesMatch = (
  current: ReadonlyMap<string, IngredientRow>,
  expected: readonly CalculationSource[]
) =>
  current.size === expected.length &&
  expected.every((source) => {
    const ingredient = current.get(source.id);
    return ingredient !== undefined && ingredientCompositionsMatch(ingredient, source);
  });
