import { createHash } from "node:crypto";
import type { IngredientRow } from "../../shared/types";
import type { RecipeSharePayload } from "../../shared/contracts/recipe-exchange";
import type { ExchangePreview } from "../../shared/application/exchange-contract";
import { canonicalFlavorKey, indexFlavorIdentities, recipeFlavorKey } from "../../shared/flavor-identity";

export const recipeFlavorId = (flavor: { manufacturer: string; name: string }) =>
  createHash("sha256").update(recipeFlavorKey(flavor)).digest("hex");

export function recipeImportFlavors(
  ingredients: readonly Pick<IngredientRow, "kind" | "is_stashed" | "name" | "manufacturer">[],
  recipes: readonly { index: number; data: RecipeSharePayload }[]
) {
  if (!recipes.length) return [];
  const current = indexFlavorIdentities(ingredients.filter((row) => row.kind === "Flavor"));
  const flavors = new Map<string, NonNullable<ExchangePreview["recipeFlavors"]>[number]>();
  for (const { index, data: recipe } of recipes) {
    for (const flavor of recipe.lines) {
      const ingredient = current.get(canonicalFlavorKey(flavor.manufacturer, flavor.name));
      if (ingredient?.is_stashed === 1) continue;
      const id = recipeFlavorId(flavor);
      const row = flavors.get(id);
      if (row) {
        if (row.recipes.at(-1) !== index) row.recipes.push(index);
      } else {
        if (flavors.size >= 50000) throw new Error("EXCHANGE_FORMAT_INVALID");
        flavors.set(id, {
          id,
          manufacturer: flavor.manufacturer,
          name: flavor.name,
          recipes: [index]
        });
      }
    }
  }
  return Array.from(flavors.values());
}
