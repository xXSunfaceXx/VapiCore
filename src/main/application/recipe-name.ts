import type { VapiDB } from "../db";
import type { RecipeRow } from "../../shared/types";

export const recipeNameKey = (name: string) => name.trim().normalize("NFC").toLocaleLowerCase("en-US");

export function assertRecipeNameAvailable(
  database: Pick<VapiDB, "listRecipes">,
  recipe: Pick<RecipeRow, "id" | "name" | "is_premix">
) {
  const key = recipeNameKey(recipe.name);
  if (
    database
      .listRecipes()
      .some(
        (existing) =>
          existing.id !== recipe.id &&
          existing.is_premix === recipe.is_premix &&
          recipeNameKey(existing.name) === key
      )
  )
    throw new Error("RECIPE_NAME_EXISTS");
}
