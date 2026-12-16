import type { DbBackupInterval } from "../shared/types";

export const DB_BACKUP_SETTINGS_DB_KEY = "db_backup_settings_v1";

type AppStateDatabase = {
  getAppState: (key: string) => string | null;
  setAppState: (key: string, valueJson: string) => void;
};

const isDbBackupInterval = (value: unknown): value is DbBackupInterval =>
  value === "disabled" ||
  value === "hourly" ||
  value === "daily" ||
  value === "weekly" ||
  value === "monthly";

export const parseStoredDbBackupInterval = (valueRaw: string | null): DbBackupInterval | null => {
  if (!valueRaw) return null;
  try {
    const parsed = JSON.parse(valueRaw) as { version?: unknown; interval?: unknown };
    return parsed.version === 1 && isDbBackupInterval(parsed.interval) ? parsed.interval : null;
  } catch {
    return null;
  }
};

export const persistDbBackupInterval = (db: AppStateDatabase, interval: DbBackupInterval) => {
  db.setAppState(DB_BACKUP_SETTINGS_DB_KEY, JSON.stringify({ version: 1, interval }));
};
