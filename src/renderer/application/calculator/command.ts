import type { IngredientRow } from "../../../shared/types";
import { calculationSource } from "../../../shared/application/calculation-composition";
import { calculationRows, recipeFromDraft, type CalculatorDraft } from "./model";

export const calculationFromDraft = (
  draft: CalculatorDraft,
  ingredients: readonly IngredientRow[],
  newId: string
) => {
  const selected = new Set(
    calculationRows(draft, ingredients)
      .filter((row) => !row.planned)
      .map((row) => row.ingredientId)
  );
  return {
    ...recipeFromDraft(draft, ingredients, newId),
    sourceCompositions: ingredients.filter((ingredient) => selected.has(ingredient.id)).map(calculationSource)
  };
};
