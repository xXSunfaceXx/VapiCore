import { storedRecipePayloadLineSchema } from "../shared/contracts/stored-recipe-payload";

export type ParsedPayloadRecipeLine = {
  ingredientId: string;
  name: string;
  manufacturer: string;
  percent: number;
};

export const parsePayloadRecipeLines = (payloadJson: string | null | undefined): ParsedPayloadRecipeLine[] => {
  const raw = String(payloadJson ?? "").trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as {
      lines?: unknown[];
      ingredients?: unknown[];
      recipe?: {
        lines?: unknown[];
        ingredients?: unknown[];
      };
    };
    const source =
      (Array.isArray(parsed?.lines) && parsed.lines) ||
      (Array.isArray(parsed?.ingredients) && parsed.ingredients) ||
      (Array.isArray(parsed?.recipe?.lines) && parsed.recipe.lines) ||
      (Array.isArray(parsed?.recipe?.ingredients) && parsed.recipe.ingredients) ||
      [];
    return source.reduce<ParsedPayloadRecipeLine[]>((acc, item, index) => {
      const result = storedRecipePayloadLineSchema.safeParse(item);
      if (!result.success) return acc;
      const row = result.data;
      const ingredientId = String(row.ingredientId ?? row.ingredient_id ?? row.aromaId ?? row.id ?? "").trim();
      const name = String(row.name ?? row.ingredientName ?? "").trim();
      const manufacturer = String(row.manufacturer ?? row.vendor ?? "").trim();
      const percent = Number(row.percent ?? row.pct ?? 0);
      if (!ingredientId && !name) return acc;
      acc.push({
        ingredientId: ingredientId || `payload-line-${index + 1}`,
        name,
        manufacturer,
        percent: Number.isFinite(percent) ? percent : 0
      });
      return acc;
    }, []);
  } catch {
    return [];
  }
};
