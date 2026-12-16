import { z } from "zod";

const percentage = z.number().finite().min(0).max(100);
export const storedRecipePayloadLineSchema = z
  .object({
    ingredientId: z.string().trim().min(1).optional(),
    ingredient_id: z.string().trim().min(1).optional(),
    aromaId: z.string().trim().min(1).optional(),
    id: z.string().trim().min(1).optional(),
    name: z.string().optional(),
    ingredientName: z.string().optional(),
    manufacturer: z.string().optional(),
    vendor: z.string().optional(),
    percent: percentage.optional(),
    pct: percentage.optional(),
    nicMgPerMl: z.number().finite().nonnegative().optional(),
    pgPct: percentage.optional(),
    vgPct: percentage.optional(),
    ml: z.number().finite().nonnegative().optional(),
    grams: z.number().finite().nonnegative().optional()
  })
  .passthrough()
  .superRefine((line, context) => {
    if (
      ![line.ingredientId, line.ingredient_id, line.aromaId, line.id, line.name, line.ingredientName].some(
        (value) => value?.trim()
      )
    ) {
      context.addIssue({ code: "custom", message: "Recipe line requires an ingredient ID or name." });
    }
    if (line.percent !== undefined && line.pct !== undefined && line.percent !== line.pct) {
      context.addIssue({ code: "custom", message: "Recipe line percentages conflict." });
    }
  });

const lines = z.array(storedRecipePayloadLineSchema).max(5000);
const storedRecipePayloadSchema = z
  .object({
    lines: lines.optional(),
    ingredients: lines.optional(),
    recipe: z.object({ lines: lines.optional(), ingredients: lines.optional() }).passthrough().optional(),
    target: z.record(z.string(), z.unknown()).optional()
  })
  .passthrough();

export const storedRecipeJsonSchema = z
  .string()
  .max(4_000_000)
  .refine((raw) => {
    try {
      return storedRecipePayloadSchema.safeParse(JSON.parse(raw)).success;
    } catch {
      return false;
    }
  }, "Stored recipe JSON contains invalid recipe data.");
