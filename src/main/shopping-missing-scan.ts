import type Database from "better-sqlite3-multiple-ciphers";
import { createHash } from "node:crypto";
import type { IngredientRow, RecipeLineRow } from "../shared/types";
import { canonicalFlavorKey } from "../shared/flavor-identity";
import { normalizeIdentityText } from "../shared/utils/text-normalize";
import { recipeExportSnapshots, recipeFlavorIdentity } from "./recipe-flavor-identity";
import { ListActionError } from "./application/list-actions-service";
import { parsePayloadRecipeLines } from "./recipe-payload-lines";
import type { ShoppingMissingRow } from "../shared/application/shopping-missing-contract";

type Ingredient = Pick<
  IngredientRow,
  "id" | "row_revision" | "name" | "manufacturer" | "kind" | "is_stashed"
>;
export type MissingFlavorCandidate = { row: ShoppingMissingRow; linkedId: string | null };
export type MissingFlavorCandidates = Map<string, MissingFlavorCandidate>;
type Tick = { completed: number; total: number };
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const identity = (row: { name: string; manufacturer: string }) =>
  canonicalFlavorKey(row.manufacturer, row.name) || JSON.stringify(["", normalizeIdentityText(row.name)]);

/** Narrow reads avoid package/storage/cost projections for every recipe and ingredient. */
export function* scanShoppingMissingSource(db: Database.Database): Generator<Tick, MissingFlavorCandidates> {
  const total = (db.prepare("SELECT COUNT(*) AS count FROM recipes").get() as { count: number }).count;
  let completed = 0;
  const tick = () => ({ completed, total });
  yield tick();
  const owned = new Set<string>();
  const shopping = new Set<string>();
  const byId = new Map<string, Ingredient>();
  const byIdentity = new Map<string, Ingredient>();
  for (const raw of db
    .prepare(
      "SELECT id, row_revision, name, manufacturer, kind, is_stashed FROM ingredients ORDER BY name COLLATE NOCASE"
    )
    .iterate()) {
    const row = raw as Ingredient;
    const key = identity(row);
    byId.set(row.id, row);
    if (row.kind === "Flavor" && Number(row.is_stashed ?? 1) === 1) owned.add(key);
    if (row.kind === "Flavor" && !byIdentity.has(key)) byIdentity.set(key, row);
    yield tick();
  }
  for (const raw of db.prepare("SELECT name, manufacturer FROM shopping_list").iterate()) {
    shopping.add(identity(raw as { name: string; manufacturer: string }));
    yield tick();
  }
  const recipes: Array<{ id: string; row_revision: number }> = [];
  for (const raw of db
    .prepare(
      "SELECT id, row_revision FROM recipes ORDER BY datetime(COALESCE(updated_at, '1970-01-01T00:00:00Z')) DESC, name COLLATE NOCASE"
    )
    .iterate()) {
    recipes.push(raw as (typeof recipes)[number]);
    yield tick();
  }
  const found = new Map<
    string,
    { name: string; manufacturer: string; linked: Ingredient | null; sources: Set<string> }
  >();
  const lookup = { getIngredient: (id: string) => byId.get(id) ?? null };
  const statements = new Map<number, { payloads: Database.Statement; lines: Database.Statement }>();
  for (let offset = 0; offset < recipes.length; offset += 100) {
    const batch = recipes.slice(offset, offset + 100);
    let queries = statements.get(batch.length);
    if (!queries) {
      const placeholders = batch.map(() => "?").join(",");
      queries = {
        payloads: db.prepare(`SELECT id, payload_json FROM recipes WHERE id IN (${placeholders})`),
        lines: db.prepare(
          `SELECT recipe_id, line_no, ingredient_id, percent, ingredient_snapshot_json FROM recipe_lines WHERE recipe_id IN (${placeholders}) ORDER BY recipe_id, line_no ASC`
        )
      };
      statements.set(batch.length, queries);
    }
    const ids = batch.map((row) => row.id);
    const payloads = new Map<string, string | null>();
    for (const raw of queries.payloads.iterate(...ids)) {
      const row = raw as { id: string; payload_json: string | null };
      payloads.set(row.id, row.payload_json);
      yield tick();
    }
    const linesByRecipe = new Map<string, RecipeLineRow[]>();
    for (const raw of queries.lines.iterate(...ids)) {
      const line = raw as RecipeLineRow;
      const lines = linesByRecipe.get(line.recipe_id) ?? [];
      lines.push(line);
      linesByRecipe.set(line.recipe_id, lines);
      yield tick();
    }
    for (const recipe of batch) {
      const payload = payloads.get(recipe.id);
      const snapshots = recipeExportSnapshots(payload);
      const lines =
        linesByRecipe.get(recipe.id) ??
        parsePayloadRecipeLines(payload).map<RecipeLineRow>((line, index) => ({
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
      for (const line of lines) {
        const flavor = recipeFlavorIdentity(lookup, line, snapshots.get(line.ingredient_id));
        if (flavor) {
          const key = identity(flavor);
          if (!owned.has(key) && !shopping.has(key)) {
            const candidate = found.get(key) ?? {
              name: flavor.name.trim(),
              manufacturer: flavor.manufacturer.trim(),
              linked: byIdentity.get(key) ?? null,
              sources: new Set<string>()
            };
            candidate.sources.add(JSON.stringify([recipe.id, recipe.row_revision, line.ingredient_id]));
            found.set(key, candidate);
            if (found.size > 5000) throw new ListActionError("INVALID_INPUT");
          }
        }
        yield tick();
      }
      completed += 1;
      yield tick();
    }
  }
  const result: MissingFlavorCandidates = new Map();
  for (const [key, candidate] of found) {
    const id = fingerprint(key);
    result.set(id, {
      row: {
        id,
        revision: fingerprint([
          candidate.name,
          candidate.manufacturer,
          candidate.linked?.id,
          candidate.linked?.row_revision,
          [...candidate.sources].sort()
        ]),
        name: candidate.name,
        manufacturer: candidate.manufacturer
      },
      linkedId: candidate.linked?.id ?? null
    });
    yield tick();
  }
  return result;
}
