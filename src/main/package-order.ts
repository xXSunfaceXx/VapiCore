import type Database from "better-sqlite3-multiple-ciphers";

export const packageTables = {
  ingredient: {
    table: "ingredient_packages",
    ownerColumn: "ingredient_id",
    ownerTable: "ingredients",
    revision: "package_inventory_revision"
  },
  premix: {
    table: "recipe_packages",
    ownerColumn: "recipe_id",
    ownerTable: "recipes",
    revision: "package_inventory_revision"
  },
  liquid: {
    table: "liquid_packages",
    ownerColumn: "liquid_id",
    ownerTable: "liquids",
    revision: "row_revision"
  }
} as const;
export type PackageKind = keyof typeof packageTables;

/** Private database order. The public package arrays already arrive in consumption order. */
export function packagePositions(db: Database.Database, kind: PackageKind, owner: string) {
  const { table, ownerColumn } = packageTables[kind];
  const rows = db.prepare(`SELECT id, sort_order FROM ${table} WHERE ${ownerColumn} = ?`).all(owner) as {
    id: string;
    sort_order: number;
  }[];
  return new Map(rows.map((row) => [row.id, row.sort_order]));
}
export function nextPackagePosition(db: Database.Database, kind: PackageKind, owner: string) {
  const { table, ownerColumn } = packageTables[kind];
  const row = db
    .prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM ${table} WHERE ${ownerColumn} = ?`)
    .get(owner) as { next: number };
  return row.next;
}
export function replacementPackagePositions(
  db: Database.Database,
  kind: PackageKind,
  owner: string,
  ids: readonly string[]
) {
  const positions = packagePositions(db, kind, owner);
  let next = [...positions.values()].reduce((max, position) => Math.max(max, position + 1), 0);
  for (const id of ids) if (!positions.has(id)) positions.set(id, next++);
  return positions;
}
/** Call inside the owner's revision-checked transaction. No quantity/profile/ledger writes. */
export function writePackageOrder(
  db: Database.Database,
  kind: PackageKind,
  owner: string,
  ids: readonly string[]
) {
  const positions = packagePositions(db, kind, owner);
  if (
    !ids.length ||
    ids.length > 10_000 ||
    positions.size !== ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !positions.has(id))
  ) {
    throw new Error("Package order must contain every package of this owner exactly once.");
  }
  const { table, ownerColumn } = packageTables[kind];
  const update = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ? AND ${ownerColumn} = ?`);
  for (const [index, id] of ids.entries())
    if (positions.get(id) !== index) {
      if (update.run(index, id, owner).changes !== 1) throw new Error("Package changed during reordering.");
    }
}
