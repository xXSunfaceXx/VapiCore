import type Database from "better-sqlite3-multiple-ciphers";
import { setImmediate } from "node:timers/promises";
import type { IngredientRow } from "../shared/types";
import { parsePayloadRecipeLines } from "./recipe-payload-lines";
import { readRecipeBaseMembers } from "./aroma-map-bases";

export async function ingredientRecipeDistribution(db: Database.Database, ingredient: IngredientRow) {
  const values = new Map<string, number>();
  const lines = db
    .prepare(
      `SELECT l.recipe_id, SUM(l.percent) AS percent
      FROM recipe_lines l JOIN recipes r ON r.id=l.recipe_id
      WHERE l.ingredient_id=? AND r.is_premix=0 AND l.percent>0 GROUP BY l.recipe_id`
    )
    .all(ingredient.id) as { recipe_id: string; percent: number }[];
  for (const line of lines) values.set(line.recipe_id, line.percent);
  // Older imported recipes may retain their rows solely in their saved formula.
  const legacyQuery = db.prepare(`SELECT rowid, id, payload_json FROM recipes r
      WHERE r.rowid>? AND r.is_premix=0 AND r.payload_json IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM recipe_lines l WHERE l.recipe_id=r.id)
      ORDER BY r.rowid LIMIT 128`);
  let cursor = 0;
  while (true) {
    const rows = legacyQuery.all(cursor) as { rowid: number; id: string; payload_json: string }[];
    if (!rows.length) break;
    for (const row of rows) {
      for (const line of parsePayloadRecipeLines(row.payload_json)) {
        if (line.ingredientId === ingredient.id && line.percent > 0)
          values.set(row.id, (values.get(row.id) ?? 0) + line.percent);
      }
    }
    cursor = rows[rows.length - 1]!.rowid;
    if (rows.length < 128) break;
    await setImmediate();
  }
  if (ingredient.kind !== "Flavor") {
    const targetKey = {
      PG: "selectedPgIngredientId",
      VG: "selectedVgIngredientId",
      Other: "selectedVpgIngredientId",
      Nicotine: "selectedNicIngredientId"
    }[ingredient.kind];
    const candidates = db
      .prepare(
        `SELECT id FROM recipes WHERE is_premix=0 AND
      json_extract(CASE WHEN json_valid(payload_json) THEN payload_json END, ?) = ?`
      )
      .all("$.target." + targetKey, ingredient.id) as { id: string }[];
    for (let offset = 0; offset < candidates.length; offset += 128) {
      await setImmediate();
      const ids = candidates.slice(offset, offset + 128).map((row) => row.id);
      for (const members of readRecipeBaseMembers(db, ids)) {
        for (const member of members) {
          if (member.id === ingredient.id)
            values.set(member.recipeId, (values.get(member.recipeId) ?? 0) + member.percent);
        }
      }
    }
  }
  const bins = new Map<number, number>();
  let total = 0,
    recipes = 0;
  for (const raw of values.values()) {
    if (!Number.isFinite(raw) || raw <= 0 || raw > 100.000001) continue;
    const percent = Math.min(100, raw);
    const bucket = Math.round(percent * 10) / 10;
    bins.set(bucket, (bins.get(bucket) ?? 0) + 1);
    total += percent;
    recipes++;
  }
  return {
    recipes,
    average: recipes ? total / recipes : 0,
    points: [...bins].sort(([a], [b]) => a - b).map(([percent, recipes]) => ({ percent, recipes }))
  };
}
