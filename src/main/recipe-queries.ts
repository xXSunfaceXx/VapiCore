import type { RecipeLineRow, RecipeRow } from "../shared/types";
import { recipeProjection } from "./inventory-sql";
import { decodePackageStorage } from "./package-storage-projection";
import { parsePayloadRecipeLines } from "./recipe-payload-lines";
import type Database from "./sqlite-driver";
import { queryInChunks } from "./sqlite-query";

export class RecipeQueries {
  constructor(private readonly db: Database.Database) {}

  listRecipes(): RecipeRow[] {
    return this.db
      .prepare(
        `SELECT ${recipeProjection()}
         FROM recipes
         ORDER BY datetime(COALESCE(updated_at, '1970-01-01T00:00:00Z')) DESC, name COLLATE NOCASE`
      )
      .all()
      .map((row) => decodePackageStorage(row as RecipeRow));
  }

  listRecipeImportHeaders() {
    return this.db.prepare("SELECT id, name, is_premix, row_revision FROM recipes ORDER BY id").all() as Pick<
      RecipeRow,
      "id" | "name" | "is_premix" | "row_revision"
    >[];
  }

  listRecipeImportSourceIds(keys: readonly string[]) {
    const rows = queryInChunks<{ key: string; value_json: string }>(
      this.db,
      keys,
      (places) => `SELECT key, value_json FROM app_state WHERE key IN (${places})`
    );
    const sources = new Map<string, string>();
    for (const row of rows) {
      const id: unknown = JSON.parse(row.value_json);
      if (typeof id === "string") sources.set(row.key, id);
    }
    return sources;
  }

  listRecipeImportCandidates(ids: readonly string[]) {
    const recipes = queryInChunks<Pick<RecipeRow, "id" | "payload_json">>(
      this.db,
      ids,
      (places) => `SELECT id, payload_json FROM recipes WHERE is_premix = 0 AND id IN (${places})`
    );
    const lines = queryInChunks<RecipeLineRow>(
      this.db,
      ids,
      (places) => `SELECT * FROM recipe_lines WHERE recipe_id IN (${places}) ORDER BY recipe_id, line_no`
    );
    const byRecipe = new Map<string, RecipeLineRow[]>();
    for (const line of lines) {
      const group = byRecipe.get(line.recipe_id);
      if (group) group.push(line);
      else byRecipe.set(line.recipe_id, [line]);
    }
    return recipes.map((recipe) => ({
      recipe,
      lines: byRecipe.get(recipe.id) ?? this.payloadRecipeLines(recipe)
    }));
  }

  getRecipeWithLines(id: string): { recipe: RecipeRow; lines: RecipeLineRow[] } | null {
    const rawRecipe = this.db.prepare(`SELECT ${recipeProjection()} FROM recipes WHERE id = ?`).get(id) as
      | RecipeRow
      | undefined;
    if (!rawRecipe) return null;
    const recipe = decodePackageStorage(rawRecipe);
    const lines = this.db
      .prepare("SELECT * FROM recipe_lines WHERE recipe_id = ? ORDER BY line_no ASC")
      .all(id) as RecipeLineRow[];
    return { recipe, lines: lines.length ? lines : this.payloadRecipeLines(recipe) };
  }

  private payloadRecipeLines(recipe: Pick<RecipeRow, "id" | "payload_json">) {
    return parsePayloadRecipeLines(recipe.payload_json).map<RecipeLineRow>((line, index) => ({
      recipe_id: recipe.id,
      line_no: index + 1,
      ingredient_id: line.ingredientId,
      percent: line.percent,
      ingredient_snapshot_json: JSON.stringify({
        ingredientId: line.ingredientId,
        name: line.name,
        manufacturer: line.manufacturer,
        percent: line.percent
      })
    }));
  }
}
