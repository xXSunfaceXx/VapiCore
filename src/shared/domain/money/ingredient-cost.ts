import type { IngredientRow } from "../../types";

export const calculateIngredientCostPerMl = (
  purchaseCost: number | null | undefined,
  purchaseVolumeMl: number | null | undefined
): number | null => {
  if (
    purchaseCost === null ||
    purchaseCost === undefined ||
    !Number.isFinite(purchaseCost) ||
    purchaseCost < 0 ||
    purchaseVolumeMl === null ||
    purchaseVolumeMl === undefined ||
    !Number.isFinite(purchaseVolumeMl) ||
    purchaseVolumeMl <= 0
  ) {
    return null;
  }
  return purchaseCost / purchaseVolumeMl;
};

export const ingredientCostPerMl = (
  ingredient: Pick<IngredientRow, "cost_per_ml" | "purchase_cost" | "purchase_volume_ml"> | null | undefined
): number | null => {
  if (!ingredient) return null;
  if (
    ingredient.cost_per_ml !== null &&
    ingredient.cost_per_ml !== undefined &&
    Number.isFinite(ingredient.cost_per_ml) &&
    ingredient.cost_per_ml >= 0
  ) {
    return ingredient.cost_per_ml;
  }

  return calculateIngredientCostPerMl(ingredient.purchase_cost, ingredient.purchase_volume_ml);
};
