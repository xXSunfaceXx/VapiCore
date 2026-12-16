import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { openSqliteDatabase } from "../sqlite-driver";
import { DB_VERSION } from "../db-migrations";
import { inspectOpenVapiDatabase } from "../db-profile";
import { readTranslationFile } from "../user-translation-service";
import {
  TRANSLATION_MAX_BYTES,
  TRANSLATION_MAX_PACKS,
  TRANSLATION_MAX_ARCHIVED_PACKS,
  archivedTranslationPackSchema
} from "../../shared/user-translations";
import type { BackupContentRestore } from "../db-backup-service";

export const PROFILE_BACKUP_CONTENT_KEY = "profile_backup_content_v1";
const contentSchema = z
  .object({
    version: z.literal(1),
    translations: archivedTranslationPackSchema.array().max(TRANSLATION_MAX_ARCHIVED_PACKS)
  })
  .strict()
  .superRefine((value, context) => {
    const languages = value.translations.map((pack) => pack.language);
    if (
      new Set(languages).size !== languages.length ||
      languages.filter((language) => language !== "es").length > TRANSLATION_MAX_PACKS ||
      value.translations.some((pack) => Buffer.byteLength(JSON.stringify(pack)) > TRANSLATION_MAX_BYTES)
    )
      context.addIssue({ code: "custom", message: "Invalid backup content." });
  });
const maximumBytes = TRANSLATION_MAX_ARCHIVED_PACKS * TRANSLATION_MAX_BYTES + 1024;
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";
const directoryExists = async (directory: string) => {
  try {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Unsafe backup content directory.");
    return true;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
};
const readTranslations = async (directory: string) => {
  if (!(await directoryExists(directory))) return [];
  const entries = await fs.readdir(directory, { withFileTypes: true });
  if (entries.length > TRANSLATION_MAX_ARCHIVED_PACKS) throw new Error("Too many translation files.");
  const packs = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isFile()) throw new Error("Unsafe translation file.");
    const file = path.join(directory, entry.name);
    const stat = await fs.lstat(file);
    if (stat.nlink !== 1) throw new Error("Linked translation file.");
    const pack = archivedTranslationPackSchema.parse(await readTranslationFile(file));
    if (entry.name !== `${pack.language}.json`) throw new Error("Invalid translation file name.");
    packs.push(pack);
  }
  if (packs.filter((pack) => pack.language !== "es").length > TRANSLATION_MAX_PACKS)
    throw new Error("Too many active translation files.");
  return packs;
};

// Content is written only into the SQLite snapshot; the live database remains untouched.
export const createProfileBackupContent = (directory: string) => ({
  prepareSnapshot: async (snapshot: string, password: string | null) => {
    const content = contentSchema.parse({
      version: 1,
      translations: await readTranslations(path.join(directory, "translations"))
    });
    const database = openSqliteDatabase(snapshot, { fileMustExist: true }, password);
    try {
      database.pragma("journal_mode = DELETE");
      database
        .prepare(
          `INSERT INTO app_state(key, value_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .run(PROFILE_BACKUP_CONTENT_KEY, JSON.stringify(content));
    } finally {
      database.close();
    }
  },
  prepareRestore: async (snapshot: string, password: string | null): Promise<BackupContentRestore | null> => {
    const database = openSqliteDatabase(snapshot, { fileMustExist: true }, password);
    let content: z.infer<typeof contentSchema>;
    try {
      inspectOpenVapiDatabase(database, DB_VERSION, { access: "write" });
      const row = database
        .prepare("SELECT length(CAST(value_json AS BLOB)) AS bytes FROM app_state WHERE key = ?")
        .get(PROFILE_BACKUP_CONTENT_KEY) as { bytes: number } | undefined;
      if (!row) return null; // Older database-only backups leave existing language files in place.
      if (row.bytes > maximumBytes) throw new Error("Backup content exceeds its limit.");
      const stored = database
        .prepare("SELECT value_json FROM app_state WHERE key = ?")
        .get(PROFILE_BACKUP_CONTENT_KEY) as { value_json: string };
      content = contentSchema.parse(JSON.parse(stored.value_json));
      database.pragma("journal_mode = DELETE");
      database.prepare("DELETE FROM app_state WHERE key = ?").run(PROFILE_BACKUP_CONTENT_KEY);
    } finally {
      database.close();
    }
    const target = path.join(directory, "translations");
    const before = JSON.stringify(await readTranslations(target));
    const staged = path.join(directory, `.translations-restore-${randomUUID()}`);
    const previous = path.join(directory, `.translations-rollback-${randomUUID()}`);
    await fs.mkdir(staged, { mode: 0o700 });
    try {
      for (const pack of content.translations)
        await fs.writeFile(path.join(staged, `${pack.language}.json`), JSON.stringify(pack, null, 2) + "\n", {
          flag: "wx",
          mode: 0o600
        });
    } catch (error) {
      await fs.rm(staged, { recursive: true, force: true });
      throw error;
    }
    return {
      replacement: { target, staged, previous },
      verifyCurrent: async () => {
        if (JSON.stringify(await readTranslations(target)) !== before)
          throw new Error("Translation files changed during restore.");
      },
      discardStaging: async () => {
        await fs.rm(staged, { recursive: true, force: true });
      }
    };
  }
});
