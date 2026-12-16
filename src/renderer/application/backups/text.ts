import { formatDate } from "../../format-date";
import texts from "../../../shared/application/backup-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
export const backupText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "backups", language, key, values);
export type BackupText = ReturnType<typeof backupText>;
export const backupDate = (value: string, language: Language) => formatDate(value, language, true);
