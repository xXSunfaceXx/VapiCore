import { describe, expect, it, vi } from "vitest";
import { newIngredient } from "../../renderer/application/ingredients/model";
import { newCalculatorDraft, recipeFromDraft } from "../../renderer/application/calculator/model";
import { validateRecipeSources } from "./recipe-source-validation";

const fixture = () => {
  const ingredient = { ...newIngredient(), id: "source", name: "Source", manufacturer: "Test" };
  const draft = newCalculatorDraft();
  draft.name = "Recipe";
  draft.lines = [{ id: "line", aromaId: ingredient.id, kind: "Flavor", percent: 5 }];
  const detail = recipeFromDraft(draft, [ingredient], "recipe");
  const database = { listIngredientsByIds: vi.fn(() => [ingredient]) };
  return { ingredient, draft, detail, database };
};
describe("recipe source validation", () => {
  it("does not invent a flavor type for imported lines without a type snapshot", () => {
    const state = fixture();
    state.detail.recipe.payload_json = "{}";
    state.database.listIngredientsByIds.mockReturnValue([{ ...state.ingredient, kind: "Other" }]);
    expect(() => validateRecipeSources(state.database, state.detail)).not.toThrow();
    expect(state.database.listIngredientsByIds).toHaveBeenCalledExactlyOnceWith(["source"]);
    state.database.listIngredientsByIds.mockReturnValue([]);
    expect(() => validateRecipeSources(state.database, state.detail)).toThrow("RECIPE_SOURCE_CHANGED");
  });
  it("checks selected zero-dose lines without mutating the saved formula", () => {
    const state = fixture();
    state.detail.lines[0]!.percent = 0;
    state.database.listIngredientsByIds.mockReturnValue([]);
    const before = JSON.stringify(state.detail);
    expect(() => validateRecipeSources(state.database, state.detail)).toThrow("RECIPE_SOURCE_CHANGED");
    expect(JSON.stringify(state.detail)).toBe(before);
  });
  it("checks both roles when the same ID is selected for incompatible base types", () => {
    const state = fixture();
    state.draft.input.selectedPgIngredientId = "source";
    state.draft.input.selectedVgIngredientId = "source";
    const detail = recipeFromDraft(state.draft, [state.ingredient], "recipe");
    state.database.listIngredientsByIds.mockReturnValue([{ ...state.ingredient, kind: "PG" }]);
    expect(() => validateRecipeSources(state.database, detail)).toThrow("RECIPE_SOURCE_CHANGED");
    expect(state.database.listIngredientsByIds).toHaveBeenCalledExactlyOnceWith(["source"]);
  });
});
