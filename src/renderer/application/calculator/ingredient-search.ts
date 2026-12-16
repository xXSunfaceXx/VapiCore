import { normalizeTextWords } from "../../../shared/utils/text-normalize";

type SearchableIngredient = {
  manufacturer?: string | null;
  name?: string | null;
};

export const normalizeIngredientSearchQuery = (valueRaw: unknown): string =>
  normalizeTextWords(String(valueRaw ?? ""));

export const ingredientMatchesSearchQuery = (
  ingredient: SearchableIngredient,
  queryRaw: unknown
): boolean => {
  const query = normalizeIngredientSearchQuery(queryRaw);
  if (!query) return true;
  const searchText = normalizeIngredientSearchQuery(
    `${ingredient.manufacturer ?? ""} ${ingredient.name ?? ""}`
  );
  return searchText.includes(query);
};
