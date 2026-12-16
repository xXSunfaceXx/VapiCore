import type { IngredientRow as Ingredient, RecipeRow as Recipe } from "../../../shared/types";
import { computeRecipeBatchCost, recipeCostIngredientIds, type RecipeBatchCost } from "./recipe-cost";
const recipeFields = [
  "payload_json",
  "target_ml",
  "target_nic_mg_ml",
  "target_pg_pct",
  "target_vg_pct",
  "nic_base_strength",
  "nic_base_carrier",
  "nic_base_density",
  "nic_pg_pct",
  "nic_vg_pct",
  "precedence",
  "is_premix",
  "allow_nic_premix"
] as const satisfies readonly (keyof Recipe)[];

const ingredientFields = [
  "kind",
  "carrier",
  "pg_pct",
  "vg_pct",
  "nic_strength_mg_ml",
  "density_g_ml",
  "cost_per_ml",
  "purchase_cost",
  "purchase_volume_ml"
] as const satisfies readonly (keyof Ingredient)[];

type CachedCost = {
  recipe: Recipe;
  ingredientIds: string[];
  ingredients: Array<Ingredient | undefined>;
  cost: RecipeBatchCost;
};
const sameIngredient = (left: Ingredient | undefined, right: Ingredient | undefined) =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    ingredientFields.every((field) => Object.is(left[field], right[field])));
export const createRecipeCostIndex = (compute = computeRecipeBatchCost) => {
  const entries = new Map<string, CachedCost>();
  let recipes = new Map<string, Recipe>();
  let stash: Record<string, Ingredient> = {};
  const lookup = {
    get size() {
      return recipes.size;
    },
    get(id: string): RecipeBatchCost | undefined {
      const recipe = recipes.get(id);
      if (!recipe) return undefined;
      const previous = entries.get(id);
      if (
        previous &&
        recipeFields.every((field) => Object.is(previous.recipe[field], recipe[field])) &&
        previous.ingredientIds.every((key, index) => sameIngredient(previous.ingredients[index], stash[key]))
      )
        return previous.cost;
      const ingredientIds =
        previous?.recipe.payload_json === recipe.payload_json
          ? previous.ingredientIds
          : recipeCostIngredientIds(recipe.payload_json);
      const next = compute(recipe, stash);
      const cost = previous && JSON.stringify(next) === JSON.stringify(previous.cost) ? previous.cost : next;
      entries.set(id, { recipe, ingredientIds, ingredients: ingredientIds.map((key) => stash[key]), cost });
      return cost;
    }
  };
  return (rows: readonly Recipe[], ingredients: Record<string, Ingredient>) => {
    recipes = new Map(rows.map((row) => [row.id, row]));
    stash = ingredients;
    for (const id of entries.keys()) if (!recipes.has(id)) entries.delete(id);
    return lookup;
  };
};
