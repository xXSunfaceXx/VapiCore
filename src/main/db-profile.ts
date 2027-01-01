import fs from "node:fs";
import type Database from "better-sqlite3-multiple-ciphers";
import { openSqliteDatabase } from "./sqlite-driver";

export const BASELINE_SCHEMA_VERSION = 37;
export const VAPICORE_SQLITE_APPLICATION_ID = 0x56415049;
export const VAPICORE_PROFILE_FORMAT_ID = "vapicore";

export type VapiDatabaseCompatibilityErrorCode =
  | "not-vapicore"
  | "invalid-profile"
  | "older-schema"
  | "newer-schema"
  | "reader-incompatible"
  | "writer-incompatible"
  | "password-required"
  | "invalid-password-or-corrupt";

export class VapiDatabaseCompatibilityError extends Error {
  readonly code: VapiDatabaseCompatibilityErrorCode;

  constructor(code: VapiDatabaseCompatibilityErrorCode, message: string) {
    super(message);
    this.name = "VapiDatabaseCompatibilityError";
    this.code = code;
  }
}

/** Signals that the already inspected database must be backed up before any schema writes. */
export class VapiDatabaseMigrationRequiredError extends Error {
  constructor() {
    super("Database migration requires a backup before opening.");
    this.name = "VapiDatabaseMigrationRequiredError";
  }
}

export type VapiDatabaseProfileInspection = {
  kind: "empty" | "vapicore";
  schemaVersion: number | null;
  minReaderVersion: number;
  minWriterVersion: number;
  missingRecipeCurves?: boolean;
};

export type VapiDatabaseFileInspection = {
  encrypted: boolean;
  requiresPassword: boolean;
  profile: VapiDatabaseProfileInspection | null;
};

const BASELINE_TABLES = [
  "meta",
  "storage_containers",
  "ingredients",
  "inventory_config",
  "ingredient_packages",
  "recipes",
  "recipe_packages",
  "recipe_lines",
  "atf_catalog",
  "atf_sync_meta",
  "app_state",
  "shopping_list",
  "stock_events",
  "mix_batches",
  "mix_batch_components",
  "inventory_ledger",
  "entity_revision_counter",
  "premix_inventory_profiles",
  "liquids",
  "liquid_packages"
];

const listUserTables = (db: Database.Database) => {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  return new Set(rows.map((row) => String(row.name ?? "").trim()).filter(Boolean));
};

const readApplicationId = (db: Database.Database) =>
  Number(db.pragma("application_id", { simple: true }) ?? 0);

const readMetaProfile = (db: Database.Database) => {
  const fields = new Set(db.prepare("SELECT name FROM pragma_table_info('meta')").pluck().all());
  if (!["version", "format_id", "min_reader_version", "min_writer_version"].every((key) => fields.has(key))) {
    throw new VapiDatabaseCompatibilityError("invalid-profile", "Incomplete VapiCore database metadata.");
  }
  const records = db
    .prepare("SELECT version, format_id, min_reader_version, min_writer_version FROM meta LIMIT 2")
    .all() as Record<string, unknown>[];
  if (records.length !== 1) {
    throw new VapiDatabaseCompatibilityError("invalid-profile", "Invalid VapiCore database metadata.");
  }
  const row = records[0]!;
  const schemaVersion = Number(row.version);
  if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
    throw new VapiDatabaseCompatibilityError("invalid-profile", "Invalid VapiCore database version.");
  }
  if (schemaVersion < BASELINE_SCHEMA_VERSION) {
    throw new VapiDatabaseCompatibilityError(
      "older-schema",
      "This database predates the first supported VapiCore version."
    );
  }
  if (row.format_id !== VAPICORE_PROFILE_FORMAT_ID) {
    throw new VapiDatabaseCompatibilityError(
      "not-vapicore",
      "The selected database is not a VapiCore profile."
    );
  }
  const minReaderVersion = Number(row.min_reader_version);
  const minWriterVersion = Number(row.min_writer_version);
  if (!Number.isInteger(minReaderVersion) || minReaderVersion < 1) {
    throw new VapiDatabaseCompatibilityError(
      "invalid-profile",
      "VapiCore minimum reader version is invalid."
    );
  }
  if (!Number.isInteger(minWriterVersion) || minWriterVersion < 1) {
    throw new VapiDatabaseCompatibilityError(
      "invalid-profile",
      "VapiCore minimum writer version is invalid."
    );
  }
  return {
    schemaVersion,
    minReaderVersion,
    minWriterVersion
  };
};

export const inspectOpenVapiDatabase = (
  db: Database.Database,
  supportedSchemaVersion: number,
  options: { allowEmpty?: boolean; access?: "read" | "write" } = {}
): VapiDatabaseProfileInspection => {
  const tables = listUserTables(db);
  if (tables.size === 0) {
    if (options.allowEmpty && readApplicationId(db) === 0) {
      return {
        kind: "empty",
        schemaVersion: null,
        minReaderVersion: 1,
        minWriterVersion: BASELINE_SCHEMA_VERSION
      };
    }
    throw new VapiDatabaseCompatibilityError("not-vapicore", "The selected database is empty.");
  }

  const applicationId = readApplicationId(db);
  if (applicationId !== VAPICORE_SQLITE_APPLICATION_ID) {
    throw new VapiDatabaseCompatibilityError(
      "not-vapicore",
      "The selected database belongs to another application."
    );
  }
  if (!tables.has("meta")) {
    throw new VapiDatabaseCompatibilityError("invalid-profile", "VapiCore database metadata is missing.");
  }

  const meta = readMetaProfile(db);
  if (meta.schemaVersion > supportedSchemaVersion) {
    throw new VapiDatabaseCompatibilityError(
      "newer-schema",
      `This VapiCore database requires a newer app version (schema ${meta.schemaVersion}, supported ${supportedSchemaVersion}).`
    );
  }
  if (meta.minReaderVersion > supportedSchemaVersion) {
    throw new VapiDatabaseCompatibilityError(
      "reader-incompatible",
      `This VapiCore database requires reader version ${meta.minReaderVersion} or newer.`
    );
  }
  if ((options.access ?? "write") === "write" && meta.minWriterVersion > supportedSchemaVersion) {
    throw new VapiDatabaseCompatibilityError(
      "writer-incompatible",
      `This VapiCore database requires writer version ${meta.minWriterVersion} or newer.`
    );
  }

  if (
    BASELINE_TABLES.some((table) => !tables.has(table)) ||
    (meta.schemaVersion >= 38 &&
      ["ingredient_recipe_curves", "production_batches", "production_counters"].some(
        (table) => !tables.has(table)
      ))
  ) {
    throw new VapiDatabaseCompatibilityError(
      "invalid-profile",
      "The VapiCore database schema is incomplete."
    );
  }

  return {
    kind: "vapicore",
    schemaVersion: meta.schemaVersion,
    minReaderVersion: meta.minReaderVersion,
    minWriterVersion: meta.minWriterVersion,
    missingRecipeCurves:
      meta.schemaVersion === BASELINE_SCHEMA_VERSION && !tables.has("ingredient_recipe_curves")
  };
};

const hasPlainSqliteHeader = (filePath: string) => {
  const header = Buffer.alloc(16);
  const descriptor = fs.openSync(filePath, "r");
  try {
    const bytesRead = fs.readSync(descriptor, header, 0, header.length, 0);
    return bytesRead === header.length && header.toString("ascii") === "SQLite format 3\0";
  } finally {
    fs.closeSync(descriptor);
  }
};

export const inspectVapiDatabaseFile = (
  filePath: string,
  supportedSchemaVersion: number,
  options: { password?: string | null; access?: "read" | "write" } = {}
): VapiDatabaseFileInspection => {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new VapiDatabaseCompatibilityError("invalid-profile", "The selected database file does not exist.");
  }
  if (fs.statSync(filePath).size === 0) {
    throw new VapiDatabaseCompatibilityError("not-vapicore", "The selected database file is empty.");
  }

  const encrypted = !hasPlainSqliteHeader(filePath);
  const password = String(options.password ?? "");
  if (encrypted && !password) {
    return {
      encrypted: true,
      requiresPassword: true,
      profile: null
    };
  }

  let db: Database.Database;
  try {
    db = openSqliteDatabase(filePath, { readonly: true, fileMustExist: true }, encrypted ? password : null);
  } catch (error) {
    if (encrypted) {
      throw new VapiDatabaseCompatibilityError(
        "invalid-password-or-corrupt",
        "The password is incorrect or the encrypted database is damaged."
      );
    }
    throw error;
  }
  try {
    return {
      encrypted,
      requiresPassword: false,
      profile: inspectOpenVapiDatabase(db, supportedSchemaVersion, { access: options.access ?? "write" })
    };
  } finally {
    db.close();
  }
};
