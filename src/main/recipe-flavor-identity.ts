import { currentRecipeSource } from "../shared/ingredient-composition";
import { z } from "zod";
import type { RecipeLineRow } from "../shared/types";

const flavorIdentitySchema = z.object({
  kind: z.literal("Flavor"),
  manufacturer: z.string().max(256),
  name: z.string().trim().min(1).max(512)
});
const exportObject = (raw: string | null | undefined): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};
export function recipeExportSnapshots(raw: string | null | undefined) {
  const payload = exportObject(raw);
  const recipe = payload.recipe as Record<string, unknown> | undefined;
  const entries = [payload.lines, payload.ingredients, recipe?.lines, recipe?.ingredients].find(
    Array.isArray
  ) as unknown[] | undefined;
  return new Map(
    (entries ?? []).flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const row = entry as Record<string, unknown>;
      return [[String(row.ingredientId ?? row.ingredient_id ?? row.aromaId ?? row.id ?? ""), row] as const];
    })
  );
}
const baseKinds = new Set<unknown>(["PG", "VG", "VPG", "Nicotine", "Other"]);

/** A known non-flavor is null. An unresolved historical line is undefined and cannot prove a duplicate. */
export function recipeFlavorIdentity(
  db: {
    getIngredient: (id: string) => { kind: string; name: string; manufacturer: string } | null | undefined;
  },
  line: RecipeLineRow,
  fallback?: Record<string, unknown>
) {
  const saved = { ...fallback, ...exportObject(line.ingredient_snapshot_json) };
  const current = currentRecipeSource(db.getIngredient(line.ingredient_id), saved.kind);
  const source: Record<string, unknown> = current ?? saved;
  if (baseKinds.has(source.kind)) return null;
  const parsed = flavorIdentitySchema.safeParse({
    ...source,
    name: source.name ?? source.ingredientName,
    manufacturer: source.manufacturer ?? source.vendor ?? ""
  });
  return parsed.success ? parsed.data : undefined;
}
