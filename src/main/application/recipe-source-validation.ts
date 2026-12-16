import { currentRecipeSource } from "../../shared/ingredient-composition";
import type { VapiDB } from "../db";
import type { IngredientRow, RecipeDetail } from "../../shared/types";
import { buildRecipeCalculationInput } from "../recipe-calculation-input";

type SourcePayload = {
  target?: Record<string, unknown>;
  lines?: { ingredientId?: unknown; kind?: unknown }[];
};

type SourceRequirement = { id: string; kind: IngredientRow["kind"] | undefined };
export function recipeSourceRequirements(detail: NonNullable<RecipeDetail>) {
  const payload: SourcePayload = JSON.parse(detail.recipe.payload_json ?? "{}");
  const input = buildRecipeCalculationInput(detail.recipe, payload, detail.recipe.target_ml);
  const sources: SourceRequirement[] = [];
  const add = (id: string | undefined, kind: IngredientRow["kind"] | undefined) => {
    if (id) sources.push({ id, kind });
  };
  if (!input.isPreMix || input.allowNicInPreMix) add(input.selectedNicIngredientId, "Nicotine");
  if (!input.isPreMix && !input.nicBaseOnlyMode) {
    add(input.selectedVpgIngredientId, "Other");
    if (!input.vpgOnlyMode) {
      add(input.selectedPgIngredientId, "PG");
      add(input.selectedVgIngredientId, "VG");
    }
  }
  const snapshotKinds = new Map((payload.lines ?? []).map((line) => [line.ingredientId, line.kind]));
  for (const line of detail.lines) {
    const kind = snapshotKinds.get(line.ingredient_id);
    const expected =
      typeof kind === "string" && ["Flavor", "Nicotine", "PG", "VG", "Other"].includes(kind)
        ? (kind as IngredientRow["kind"])
        : undefined;
    add(line.ingredient_id, expected);
  }
  return sources;
}

export function sourcesMatch(
  sources: readonly SourceRequirement[],
  ingredients: ReadonlyMap<string, IngredientRow>
) {
  return sources.every((source) => {
    const ingredient = ingredients.get(source.id);
    return currentRecipeSource(ingredient, source.kind) !== null;
  });
}

export function validateRecipeSources(
  database: Pick<VapiDB, "listIngredientsByIds">,
  detail: NonNullable<RecipeDetail>
) {
  const sources = recipeSourceRequirements(detail);
  const ingredients = new Map(
    database
      .listIngredientsByIds([...new Set(sources.map((source) => source.id))])
      .map((ingredient) => [ingredient.id, ingredient])
  );
  if (!sourcesMatch(sources, ingredients)) throw new Error("RECIPE_SOURCE_CHANGED");
  return ingredients;
}
