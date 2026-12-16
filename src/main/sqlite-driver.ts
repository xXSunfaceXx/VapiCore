import Database from "better-sqlite3-multiple-ciphers";
import fs from "node:fs";
import path from "node:path";

export const SQLCIPHER_COMPATIBILITY = 4;

const sqliteFilePath = (filePath: string) => {
  if (process.platform !== "win32") return filePath;
  const filename = filePath.trim();
  // The driver interprets anonymous databases and SQLite URIs before opening a file.
  if (!filename || filename === ":memory:" || filename.startsWith("file:")) return filePath;
  return path.toNamespacedPath(filename);
};

export const connectSqliteDatabase = (filePath: string, options?: Database.Options) =>
  new Database(sqliteFilePath(filePath), options);

export const backupSqliteDatabase = (db: Database.Database, targetPath: string) =>
  db.backup(sqliteFilePath(targetPath));

export const configureSqlCipher = (db: Database.Database) => {
  db.pragma("cipher='sqlcipher'");
  db.pragma(`legacy=${SQLCIPHER_COMPATIBILITY}`);
};

export const applySqlCipherKey = (db: Database.Database, password: string) => {
  configureSqlCipher(db);
  db.key(Buffer.from(password, "utf8"));
};

export const assertSqliteReadable = (db: Database.Database) => {
  db.prepare("SELECT count(*) AS count FROM sqlite_master").get();
};

export const checkpointSqliteForFileCopy = (db: Database.Database) => {
  const result = db.pragma("wal_checkpoint(TRUNCATE)") as Array<{
    busy: number;
    log: number;
    checkpointed: number;
  }>;
  if (result.length !== 1 || result[0]?.busy !== 0 || result[0].log !== result[0].checkpointed) {
    throw new Error("Database snapshot deferred because its WAL checkpoint could not finish.");
  }
};

export const copySqliteFileSnapshot = (db: Database.Database, targetPath: string) => {
  const originalJournalMode = String(db.pragma("journal_mode", { simple: true })).toLowerCase();
  const originalBusyTimeout = Number(db.pragma("busy_timeout", { simple: true }));
  if (db.inTransaction) throw new Error("Database snapshot cannot run during a transaction.");
  db.pragma("busy_timeout = 0");
  let journalChanged = false;
  const errors: unknown[] = [];
  try {
    checkpointSqliteForFileCopy(db);
    if (String(db.pragma("journal_mode = DELETE", { simple: true })).toLowerCase() !== "delete") {
      throw new Error("Database snapshot could not acquire a stable journal mode.");
    }
    journalChanged = originalJournalMode === "wal";
    db.exec("BEGIN EXCLUSIVE");
    try {
      fs.copyFileSync(db.name, targetPath, fs.constants.COPYFILE_EXCL);
    } finally {
      db.exec("ROLLBACK");
    }
  } catch (error) {
    errors.push(error);
  }
  try {
    if (journalChanged && String(db.pragma("journal_mode = WAL", { simple: true })).toLowerCase() !== "wal") {
      throw new Error("Database snapshot could not restore WAL journal mode.");
    }
  } catch (error) {
    errors.push(error);
  }
  try {
    db.pragma(`busy_timeout = ${originalBusyTimeout}`);
  } catch (error) {
    errors.push(error);
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1)
    throw new AggregateError(errors, "Database snapshot failed and journal settings need recovery.");
};

export const openSqliteDatabase = (
  filePath: string,
  options?: Database.Options,
  password?: string | null
) => {
  const db = connectSqliteDatabase(filePath, options);
  try {
    if (password) applySqlCipherKey(db, password);
    assertSqliteReadable(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
};

export default Database;
