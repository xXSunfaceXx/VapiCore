import { parseAtfIngredientId } from "../../../shared/atf-identity";
import { canonicalFlavorKey, indexFlavorIdentities } from "../../../shared/flavor-identity";
import type { IngredientRow, RecipeDetail } from "../../../shared/types";
import { recipeDetails } from "./recipe-details";

// Resolve only on explicit recipe opening. Refreshing stock never changes a selection.
export function purchasedRecipeIngredients(
  detail: NonNullable<RecipeDetail>,
  ingredients: readonly IngredientRow[]
) {
  const replacements = new Map<string, string>();
  const existing = new Set(ingredients.map((row) => row.id));
  const owned = indexFlavorIdentities(
    ingredients.filter((row) => row.kind === "Flavor" && row.is_stashed === 1)
  );
  const payload = recipeDetails(detail, []);
  const snapshots = recipeDetails({ ...detail, recipe: { ...detail.recipe, payload_json: null } }, []);
  if (payload.incomplete || snapshots.incomplete) return replacements;
  const identities = new Map<string, { key: string; flavor: boolean } | null>();
  for (const row of [...payload.rows, ...snapshots.rows]) {
    const key = canonicalFlavorKey(row.manufacturer, row.name);
    if (!row.ingredientId || !key) continue;
    const previous = identities.get(row.ingredientId);
    identities.set(
      row.ingredientId,
      previous === null || (previous && previous.key !== key)
        ? null
        : { key, flavor: row.kind === "Flavor" || previous?.flavor === true }
    );
  }
  for (const line of detail.lines) {
    if (existing.has(line.ingredient_id)) continue;
    const identity = identities.get(line.ingredient_id);
    if (!identity?.flavor) continue;
    const ingredient = owned.get(identity.key);
    if (!ingredient) continue;
    const oldAtf = parseAtfIngredientId(line.ingredient_id);
    const newAtf = parseAtfIngredientId(ingredient.id);
    if (oldAtf !== null && newAtf !== null && oldAtf !== newAtf) continue;
    replacements.set(line.ingredient_id, ingredient.id);
  }
  return replacements;
}
