import type Database from "better-sqlite3-multiple-ciphers";
import { createBaseline, RECIPE_CURVES_TABLE } from "./db-baseline";
import { BASELINE_SCHEMA_VERSION, type VapiDatabaseProfileInspection } from "./db-profile";
import { createProductionSchema } from "./production-batches";
import { backfillProductionBatches } from "./production-batch-history";

export const DB_VERSION = 39;

type Migration = {
  version: number;
  up: (db: Database.Database) => void;
};

// Append one step for each schema change after the first published database.
const MIGRATIONS: readonly Migration[] = [
  { version: 38, up: createProductionSchema },
  { version: 39, up: backfillProductionBatches }
];

export function validateDbMigrationVersions(versions: readonly number[], target: number): void {
  if (!Number.isSafeInteger(target) || target < BASELINE_SCHEMA_VERSION) {
    throw new Error("Invalid target database version.");
  }
  let expected = BASELINE_SCHEMA_VERSION;
  for (const version of versions) {
    expected += 1;
    if (version !== expected) throw new Error(`Expected migration to schema ${expected}.`);
  }
  if (expected !== target) throw new Error(`Migration plan does not reach schema ${target}.`);
}

export function runDbMigrations(
  db: Database.Database,
  profile: VapiDatabaseProfileInspection,
  target = DB_VERSION,
  migrations = MIGRATIONS
): void {
  validateDbMigrationVersions(
    migrations.map((step) => step.version),
    target
  );
  const from = profile.schemaVersion ?? BASELINE_SCHEMA_VERSION;
  if (from < BASELINE_SCHEMA_VERSION || from > target) throw new Error("Unsupported database version.");
  if (profile.kind === "vapicore" && from === target && !profile.missingRecipeCurves) return;

  db.transaction(() => {
    if (profile.kind === "empty") {
      createBaseline(db);
    } else if (profile.missingRecipeCurves) {
      // The first schema 37 builds predate the opt-in table for personal flavor curves.
      db.exec(RECIPE_CURVES_TABLE);
    }
    for (const step of migrations) {
      if (step.version <= from) continue;
      step.up(db);
      const { changes } = db
        .prepare("UPDATE meta SET version = ?, min_writer_version = ? WHERE version = ?")
        .run(step.version, step.version, step.version - 1);
      if (changes !== 1) throw new Error("Database version changed during migration.");
    }
  }).immediate();
}
