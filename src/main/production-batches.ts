import type Database from "./sqlite-driver";
import type { PackageOwner } from "../shared/application/packages-contract";
import { productionBatchSchema, type ProductionBatch } from "../shared/production-batch";
import type { PremixInventoryProfile } from "./premix-inventory-profile";
import type { MixBatchComponentRow, RecipeLineRow } from "../shared/types";
import { queryInChunks } from "./sqlite-query";

// Batch identifiers must survive a statistics reset and never be reissued after
// the corresponding item has been deleted. Counters therefore carry no item data.
export function createProductionSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE production_counters (
      prefix TEXT PRIMARY KEY NOT NULL,
      counter INTEGER NOT NULL CHECK (counter > 0)
    );
    CREATE TABLE production_batches (
      id INTEGER PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      ingredient_id TEXT REFERENCES ingredients(id) ON DELETE CASCADE,
      recipe_id TEXT REFERENCES recipes(id) ON DELETE CASCADE,
      liquid_id TEXT REFERENCES liquids(id) ON DELETE CASCADE,
      package_id TEXT,
      mixed_at TEXT NOT NULL,
      produced_ml REAL NOT NULL CHECK (produced_ml > 0),
      pg_pct REAL,
      vg_pct REAL,
      nic_strength_mg_ml REAL,
      premix_percent REAL,
      flavours_json TEXT,
      CHECK ((ingredient_id IS NOT NULL) + (recipe_id IS NOT NULL) + (liquid_id IS NOT NULL) = 1)
    );
    CREATE INDEX production_bases ON production_batches(ingredient_id) WHERE ingredient_id IS NOT NULL;
    CREATE INDEX production_premixes ON production_batches(recipe_id) WHERE recipe_id IS NOT NULL;
    CREATE UNIQUE INDEX production_liquids ON production_batches(liquid_id) WHERE liquid_id IS NOT NULL;
  `);
}

const owners = {
  ingredients: { prefix: "B", column: "ingredient_id" },
  premixes: { prefix: "P", column: "recipe_id" },
  liquids: { prefix: "L", column: "liquid_id" }
} as const;

const twoDigits = (n: number) => String(n).padStart(2, "0");

export type BatchIngredient = Pick<
  MixBatchComponentRow,
  "item_id" | "role" | "item_kind_snapshot" | "item_name_snapshot" | "manufacturer_snapshot"
>;

export function premixBatchFlavours(
  lines: Pick<RecipeLineRow, "ingredient_id" | "percent">[],
  components: BatchIngredient[]
) {
  const flavours = new Map(
    components
      .filter((component) => component.role === "recipe-line" && component.item_kind_snapshot === "Flavor")
      .map((component) => [component.item_id, component])
  );
  return lines.flatMap((line) => {
    const source = flavours.get(line.ingredient_id);
    return source && line.percent > 0
      ? [
          {
            name: source.item_name_snapshot,
            manufacturer: source.manufacturer_snapshot,
            percent: line.percent
          }
        ]
      : [];
  });
}

export function premixBatchDetails(
  profile: PremixInventoryProfile,
  lines: RecipeLineRow[],
  components: MixBatchComponentRow[]
) {
  return {
    pg_pct: profile.pgPct,
    vg_pct: profile.vgPct,
    nic_strength_mg_ml: profile.nicStrengthMgMl,
    premix_percent: profile.percent,
    flavours: premixBatchFlavours(lines, components)
  };
}

export function recordProductionBatch(
  db: Database.Database,
  owner: PackageOwner,
  batch: Omit<ProductionBatch, "code">
): void {
  if (!db.inTransaction) throw new Error("Missing production transaction.");
  const { prefix, column } = owners[owner.group];
  const when = new Date(batch.mixed_at);
  const day = [when.getDate(), when.getMonth() + 1, when.getFullYear() % 100].map(twoDigits).join("");
  const key = `${prefix}-${day}`;
  const counter = db
    .prepare(
      `
    INSERT INTO production_counters (prefix, counter) VALUES (?, 1)
    ON CONFLICT(prefix) DO UPDATE SET counter = counter + 1 RETURNING counter
  `
    )
    .pluck()
    .get(key) as number;
  const { code } = productionBatchSchema.parse({ ...batch, code: `${key}-${twoDigits(counter)}` });
  db.prepare(
    `
    INSERT INTO production_batches
      (code, ${column}, mixed_at, produced_ml, package_id, pg_pct, vg_pct, nic_strength_mg_ml,
       premix_percent, flavours_json)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `
  ).run(
    code,
    owner.id,
    batch.mixed_at,
    batch.produced_ml,
    batch.package_id ?? null,
    batch.pg_pct ?? null,
    batch.vg_pct ?? null,
    batch.nic_strength_mg_ml ?? null,
    batch.premix_percent ?? null,
    batch.flavours ? JSON.stringify(batch.flavours) : null
  );
}

// Package rows are replaced wholesale on edit, so an ON DELETE action on a
// package FK would erase the link on simple moves or renames.
export function detachRemovedPackages(
  db: Database.Database,
  group: "ingredients" | "premixes",
  id?: string
): void {
  const { column } = owners[group];
  const packages = group === "ingredients" ? "ingredient_packages" : "recipe_packages";
  db.prepare(
    `
    UPDATE production_batches SET package_id=NULL
    WHERE ${column} ${id ? "= ?" : "IS NOT NULL"} AND package_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM ${packages} p
        WHERE p.id = production_batches.package_id AND p.${column} = production_batches.${column}
      )
  `
  ).run(...(id ? [id] : []));
}

export function withProductionBatches<T extends { id: string }>(
  db: Database.Database,
  group: PackageOwner["group"],
  rows: T[],
  details = false
): (T & { production_batches?: ProductionBatch[] })[] {
  const column = owners[group].column;
  const byId = new Map<string, ProductionBatch[]>();
  const batches = queryInChunks<{
    owner: string;
    code: string;
    mixed_at: string;
    produced_ml: number;
    package_id: string | null;
    pg_pct: number | null;
    vg_pct: number | null;
    nic_strength_mg_ml: number | null;
    premix_percent: number | null;
    flavours_json: string | null;
  }>(
    db,
    rows.map((row) => row.id),
    (placeholders) => `
    SELECT ${column} AS owner, code, mixed_at, produced_ml, package_id, pg_pct, vg_pct,
           nic_strength_mg_ml, premix_percent, ${details ? "flavours_json" : "NULL"} AS flavours_json
    FROM production_batches WHERE ${column} IN (${placeholders}) ORDER BY mixed_at DESC, id DESC
  `
  );
  for (const {
    owner,
    code,
    mixed_at,
    produced_ml,
    package_id,
    pg_pct,
    vg_pct,
    nic_strength_mg_ml,
    premix_percent,
    flavours_json
  } of batches) {
    const history = byId.get(owner) ?? [];
    history.push({
      code,
      mixed_at,
      produced_ml,
      ...(package_id && { package_id }),
      ...(pg_pct !== null && { pg_pct }),
      ...(vg_pct !== null && { vg_pct }),
      ...(nic_strength_mg_ml !== null && { nic_strength_mg_ml }),
      ...(premix_percent !== null && { premix_percent }),
      ...(flavours_json && { flavours: JSON.parse(flavours_json) })
    });
    byId.set(owner, history);
  }
  return rows.map((row) => {
    const production_batches = byId.get(row.id);
    return production_batches ? { ...row, production_batches } : row;
  });
}
