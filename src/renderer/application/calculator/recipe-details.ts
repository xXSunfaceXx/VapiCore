import {
  storedRecipeJsonSchema,
  storedRecipePayloadLineSchema
} from "../../../shared/contracts/stored-recipe-payload";
import type { IngredientKind, IngredientRow, RecipeDetail, RecipeLineRow } from "../../../shared/types";
import { roundTo } from "../../../shared/utils/math";

export type RecipeDetailsRow = {
  id: string;
  ingredientId: string;
  name: string;
  manufacturer: string;
  kind: IngredientKind | null;
  percent: number;
  ml: number | null;
  grams: number | null;
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const positive = (value: unknown) => {
  const number = amount(value);
  return number !== null && number > 0 ? number : null;
};
const ingredientId = (line: Record<string, unknown>) =>
  text(line.ingredientId ?? line.ingredient_id ?? line.aromaId ?? line.id);
const kind = (value: unknown): IngredientKind | null => {
  const normalized = text(value).toLowerCase();
  if (["flavor", "flavour", "aroma", "arôme"].includes(normalized)) return "Flavor";
  if (normalized === "pg") return "PG";
  if (normalized === "vg") return "VG";
  if (normalized === "nic" || normalized.startsWith("nic ") || /nicotine|nikotin/.test(normalized))
    return "Nicotine";
  if (["other", "sonstige", "autre", "vpg"].includes(normalized) || normalized.includes("base"))
    return "Other";
  return null;
};

export function recipeDetails(detail: RecipeDetail | undefined, ingredients: readonly IngredientRow[]) {
  const rows: RecipeDetailsRow[] = [];
  if (!detail) return { rows, totalPercent: 0, incomplete: false };
  const lookup = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const raw = detail.recipe.payload_json?.trim();
  let incomplete = Boolean(raw && !storedRecipeJsonSchema.safeParse(raw).success);
  const payload = raw && !incomplete ? record(JSON.parse(raw)) : {};
  const nested = record(payload.recipe);
  const source = [payload.lines, payload.ingredients, nested.lines, nested.ingredients].find(Array.isArray);
  const volume = positive(detail.recipe.target_ml);
  const snapshot = (line: RecipeLineRow) => {
    if (!line.ingredient_snapshot_json?.trim()) return {};
    try {
      if (line.ingredient_snapshot_json.length > 4_000_000) throw new Error("Invalid snapshot size");
      const result = storedRecipePayloadLineSchema.safeParse(JSON.parse(line.ingredient_snapshot_json));
      if (!result.success || (ingredientId(result.data) && ingredientId(result.data) !== line.ingredient_id))
        throw new Error("Invalid snapshot");
      return result.data;
    } catch {
      incomplete = true;
      return {};
    }
  };
  const sources: { saved: Record<string, unknown>; line?: RecipeLineRow }[] = source?.length
    ? source.map((saved) => ({ saved: record(saved) }))
    : [...detail.lines]
        .sort((left, right) => (left.line_no ?? 0) - (right.line_no ?? 0))
        .map((line) => ({ line, saved: snapshot(line) }));
  for (const [index, entry] of sources.entries()) {
    const saved = entry.saved;
    const id = entry.line?.ingredient_id ?? ingredientId(saved);
    const ingredient = lookup.get(id);
    const rowKind = kind(saved.kind) ?? ingredient?.kind ?? null;
    if (id.startsWith("__recipe-base-") || (rowKind !== null && rowKind !== "Flavor")) continue;
    const percent = amount(saved.percent ?? saved.pct ?? entry.line?.percent ?? 0);
    if (percent === null || percent > 100) {
      incomplete = true;
      continue;
    }
    const storedMl = amount(saved.ml ?? saved.milliliters);
    const ml = storedMl ?? (volume === null ? null : roundTo((percent / 100) * volume, 6));
    const density = positive(saved.density_g_ml) ?? positive(ingredient?.density_g_ml);
    const storedGrams = amount(saved.grams);
    const grams = storedGrams ?? (ml === 0 ? 0 : ml !== null && density !== null ? ml * density : null);
    rows.push({
      id: String(index),
      ingredientId: id,
      name: text(saved.name ?? saved.ingredientName) || ingredient?.name || "",
      manufacturer: text(saved.manufacturer ?? saved.vendor) || ingredient?.manufacturer || "",
      kind: rowKind,
      percent,
      ml: ml !== null && Number.isFinite(ml) ? roundTo(ml, 6) : null,
      grams: grams !== null && Number.isFinite(grams) ? roundTo(grams, 6) : null
    });
  }
  return {
    rows,
    totalPercent: roundTo(
      rows.reduce((sum, row) => sum + row.percent, 0),
      10
    ),
    incomplete
  };
}
