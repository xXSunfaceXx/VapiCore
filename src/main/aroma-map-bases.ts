import type Database from "better-sqlite3-multiple-ciphers";
import type { IngredientRow, RecipeLineRow, RecipeRow } from "../shared/types";
import { calcRecipe } from "../shared/domain/mixing/calculate-mix";
import { buildRecipeCalculationInput } from "./recipe-calculation-input";
import { parsePayloadRecipeLines } from "./recipe-payload-lines";
import { syntheticIngredient } from "./recipe-mix-service";

const object = (text: string | null | undefined): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};
const kinds = new Set(["Flavor", "Nicotine", "PG", "VG", "Other"]);

// Reuse the original solver for fixed base rows, which are stored in the target
// rather than recipe_lines. Pure reads, no batches, stock or temporary DB writes.
export function* readRecipeBaseMembers(db: Database.Database, recipeIds: string[]) {
  // A full map can contain thousands of recipes. Release snapshots between batches.
  for (let offset = 0; offset < recipeIds.length; offset += 128)
    yield* readBatch(db, recipeIds.slice(offset, offset + 128));
}

function* readBatch(db: Database.Database, recipeIds: string[]) {
  const selected = JSON.stringify(recipeIds);
  const recipes = db
    .prepare(
      `SELECT * FROM recipes WHERE is_premix=0 AND json_valid(payload_json)
    AND json_type(payload_json, '$.target')='object' AND id IN (SELECT value FROM json_each(?))`
    )
    .all(selected) as RecipeRow[];
  const linesByRecipe = new Map<string, RecipeLineRow[]>();
  for (const row of db
    .prepare("SELECT * FROM recipe_lines WHERE recipe_id IN (SELECT value FROM json_each(?))")
    .all(selected) as RecipeLineRow[]) {
    const lines = linesByRecipe.get(row.recipe_id) ?? [];
    lines.push(row);
    linesByRecipe.set(row.recipe_id, lines);
  }
  for (const recipe of recipes) {
    if (linesByRecipe.has(recipe.id)) continue;
    const lines = parsePayloadRecipeLines(recipe.payload_json)
      .filter((line) => line.percent > 0)
      .map<RecipeLineRow>((line, index) => ({
        recipe_id: recipe.id,
        line_no: index + 1,
        ingredient_id: line.ingredientId,
        percent: line.percent,
        ingredient_snapshot_json: ""
      }));
    linesByRecipe.set(recipe.id, lines);
  }
  const ids = new Set<string>();
  for (const rows of linesByRecipe.values()) for (const row of rows) ids.add(row.ingredient_id);
  const inputs = recipes.map((recipe) => {
    const payload = object(recipe.payload_json);
    const input = buildRecipeCalculationInput(
      recipe,
      { target: payload.target as Record<string, unknown> },
      100
    );
    for (const id of [
      input.selectedPgIngredientId,
      input.selectedVgIngredientId,
      input.selectedVpgIngredientId,
      input.selectedNicIngredientId
    ]) {
      if (id) ids.add(id);
    }
    return { recipe, payload, input };
  });
  const ingredients = new Map(
    (
      db
        .prepare("SELECT * FROM ingredients WHERE id IN (SELECT value FROM json_each(?))")
        .all(JSON.stringify([...ids])) as IngredientRow[]
    ).map((row) => [row.id, row])
  );
  type Member = {
    recipeId: string;
    percent: number;
    id: string;
    name: string;
    manufacturer: string;
    kind: IngredientRow["kind"];
  };
  for (const { recipe, payload, input } of inputs) {
    const members: Member[] = [];
    yield [];
    const sources = [
      [input.selectedPgIngredientId, "PG", "pgMl"],
      [input.selectedVgIngredientId, "VG", "vgMl"],
      [input.selectedVpgIngredientId, "Other", "vpgMl"],
      [input.selectedNicIngredientId, "Nicotine", "nicBaseMl"]
    ] as const;
    if (!sources.some(([id]) => id && ingredients.has(id))) continue;
    const rows = (linesByRecipe.get(recipe.id) ?? []).filter((row) => row.percent > 0);
    const snapshots = Array.isArray(payload.lines)
      ? payload.lines.filter(
          (v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
        )
      : [];
    const lookup: Record<string, IngredientRow> = Object.create(null);
    let complete = true;
    for (const row of rows) {
      let ingredient = ingredients.get(row.ingredient_id);
      if (!ingredient) {
        const stored = object(row.ingredient_snapshot_json);
        const snapshot = Object.keys(stored).length
          ? {
              ...stored,
              pgPct: stored.pg_pct,
              vgPct: stored.vg_pct,
              nicMgPerMl: stored.nic_strength_mg_ml
            }
          : snapshots.find((s) => s.ingredientId === row.ingredient_id);
        if (!snapshot || !kinds.has(String(snapshot.kind))) {
          complete = false;
          break;
        }
        ingredient = syntheticIngredient(row.ingredient_id, snapshot);
      }
      lookup[row.ingredient_id] = ingredient;
    }
    if (!complete) continue;
    for (const [id, kind] of sources) {
      if (!id) continue;
      const ingredient = ingredients.get(id);
      if (ingredient?.kind === kind) lookup[id] = ingredient;
    }
    const calculation = calcRecipe(
      lookup,
      rows.map((line, index) => ({
        id: String(index),
        aromaId: line.ingredient_id,
        percent: line.percent
      })),
      input
    );
    if (calculation.status !== "valid") continue;
    for (const [id, kind, amount] of sources) {
      const ingredient = id ? ingredients.get(id) : undefined;
      if (ingredient?.kind === kind && calculation.totals[amount] > 0.000001)
        members.push({
          recipeId: recipe.id,
          percent: calculation.totals[amount],
          id: ingredient.id,
          name: ingredient.name,
          manufacturer: ingredient.manufacturer,
          kind: ingredient.kind
        });
    }
    yield members;
  }
}
