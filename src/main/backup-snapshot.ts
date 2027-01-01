import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { createBaselineSchema } from "./db-baseline";
import { DB_VERSION } from "./db-migrations";
import { inspectOpenVapiDatabase } from "./db-profile";
import { createProductionSchema } from "./production-batches";
import { readEncryptedBackup } from "./db-security";
import Database, { openSqliteDatabase } from "./sqlite-driver";

// Backups made before enabling encryption are wrapped as authenticated containers.
// Neither verification nor restoration may materialize their plaintext on disk.
export async function inspectProtectedSnapshot(
  filename: string,
  password: string,
  inspect?: (source: Database.Database) => void
) {
  const snapshot = await readEncryptedBackup(filename, password);
  try {
    if (snapshot.length < 100 || snapshot.toString("latin1", 0, 16) !== "SQLite format 3\0")
      throw new Error("Invalid SQLite backup.");
    // A standalone snapshot has no WAL. Normalize only the private memory copy
    // for sqlite3_deserialize (https://sqlite.org/c3ref/deserialize.html).
    if (snapshot[18] === 2 && snapshot[19] === 2) snapshot[18] = snapshot[19] = 1;
    const source = new Database(snapshot);
    try {
      source.pragma("temp_store = MEMORY");
      source.pragma("trusted_schema = OFF");
      source.pragma("query_only = ON");
      if (source.pragma("quick_check", { simple: true }) !== "ok")
        throw new Error("Backup failed verification.");
      inspect?.(source);
    } finally {
      source.close();
    }
  } finally {
    snapshot.fill(0);
  }
}

const schema = (db: Database.Database) =>
  db
    .prepare("SELECT type, name, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name")
    .all() as { type: string; name: string; sql: string }[];

// Only names from the freshly created, trusted VapiCore schema enter statements.
// Never execute DDL, triggers or expressions supplied by an archive.
const identifier = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw new Error("Unexpected backup identifier.");
  return `"${name}"`;
};

function copyTable(source: Database.Database, target: Database.Database, table: string) {
  const columns = target
    .prepare<[string], string>("SELECT name FROM pragma_table_info(?)")
    .pluck()
    .all(table);
  const fields = ["rowid", ...columns].map(identifier).join(",");
  const bindings = Array(columns.length + 1)
    .fill("?")
    .join(",");
  const select = source
    .prepare(`SELECT ${fields} FROM ${identifier(table)}`)
    .raw()
    .safeIntegers();
  const insert = target.prepare(`INSERT INTO ${identifier(table)} (${fields}) VALUES (${bindings})`);
  for (const row of select.iterate()) insert.run(row);
}

export async function restoreProtectedSnapshot(filename: string, stage: string, password: string) {
  await inspectProtectedSnapshot(filename, password, (source) => {
    const { missingRecipeCurves, schemaVersion } = inspectOpenVapiDatabase(source, DB_VERSION);
    const include = (entry: { name: string }) =>
      !missingRecipeCurves || entry.name !== "ingredient_recipe_curves";
    fs.closeSync(fs.openSync(stage, "wx", 0o600));
    const target = openSqliteDatabase(stage, { fileMustExist: true }, password);
    try {
      target.pragma("temp_store = MEMORY");
      target.pragma("foreign_keys = ON");
      target
        .transaction(() => {
          target.pragma("defer_foreign_keys = ON");
          createBaselineSchema(target, () => {
            if (schemaVersion !== null && schemaVersion >= 38) createProductionSchema(target);
            for (const table of schema(target).filter(include)) {
              if (table.type === "table") copyTable(source, target, table.name);
            }
            // Deleted entries may have moved these counters beyond the last retained row.
            target.exec("DELETE FROM sqlite_sequence");
            copyTable(source, target, "sqlite_sequence");
          });
          if (!isDeepStrictEqual(schema(source), schema(target).filter(include)))
            throw new Error("Unsupported backup schema.");
          if (target.prepare("PRAGMA foreign_key_check").get()) throw new Error("Invalid backup references.");
        })
        .immediate();
    } finally {
      target.close();
    }
  });
}
