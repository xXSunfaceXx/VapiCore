import type {
  RecipeExportPayload,
  RecipeImportPayload,
  RecipeSharePayload
} from "../../shared/contracts/recipe-exchange";
import type { IngredientRow } from "../../shared/types";
import { createImportedIngredientId } from "../../shared/flavor-identity";
type Ingredient = Pick<IngredientRow, "kind">;
type ImportedRecipeLineLike = {
  ingredientId?: unknown;
  ingredient_id?: unknown;
  aromaId?: unknown;
  kind?: unknown;
  name?: unknown;
};

const NON_FLAVOR_KIND_KEYS = new Set([
  "nicotine",
  "nicotinebase",
  "nikotin",
  "nikotinbase",
  "pg",
  "vg",
  "vpg",
  "other",
  "base",
  "basis",
  "propyleneglycol",
  "propylenglykol",
  "vegetableglycerin",
  "pflanzlichesglycerin"
]);
const NON_FLAVOR_NAME_KEYS = new Set([
  "nicotine",
  "nikotin",
  "nicotine base",
  "nikotin base",
  "pg",
  "pg base",
  "vg",
  "vg base",
  "vpg",
  "vpg base",
  "propylene glycol",
  "propylenglykol",
  "vegetable glycerin",
  "pflanzliches glycerin",
  "base",
  "basis"
]);

const normalizeImportLabelKey = (value: unknown) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const recipeSharePayloadToExchangePayload = (payload: RecipeSharePayload): RecipeExportPayload => ({
  formatVersion: 1,
  appVersion: payload.appVersion,
  exportedAt: payload.exportedAt,
  recipe: {
    id: "portable-recipe",
    name: payload.recipe.name,
    isPreMix: false,
    steepDays: payload.recipe.steepDays ?? null,
    notes: payload.recipe.notes ?? null
  },
  target: {},
  lines: payload.lines.map((line, index) => ({
    index,
    ingredientId: createImportedIngredientId(),
    kind: "Flavor",
    manufacturer: line.manufacturer,
    name: line.name,
    percent: line.percent,
    nicMgPerMl: 0,
    pgPct: 0,
    vgPct: 0,
    ml: 0,
    grams: 0
  }))
});

export const recipeImportPayloadToExchangePayload = (payload: RecipeImportPayload): RecipeExportPayload => {
  if (payload.formatVersion === 3) return recipeSharePayloadToExchangePayload(payload);
  if (payload.formatVersion === 2) return payload.exchange;
  return payload;
};

const importedLineIngredientId = (line: ImportedRecipeLineLike) =>
  String(line.ingredientId ?? line.ingredient_id ?? line.aromaId ?? "").trim();

export const isImportedRecipeFlavorLine = (
  line: ImportedRecipeLineLike,
  ingredients: Record<string, Ingredient>,
  blockedIngredientIds: ReadonlySet<string> = new Set()
) => {
  const ingredientId = importedLineIngredientId(line);
  if (ingredientId && blockedIngredientIds.has(ingredientId)) return false;
  const ingredient = ingredientId ? ingredients[ingredientId] : null;
  if (ingredient) return ingredient.kind === "Flavor";

  const kindKey = normalizeImportLabelKey(line.kind).replace(/\s+/g, "");
  if (NON_FLAVOR_KIND_KEYS.has(kindKey)) return false;

  const nameKey = normalizeImportLabelKey(line.name);
  return !NON_FLAVOR_NAME_KEYS.has(nameKey);
};
