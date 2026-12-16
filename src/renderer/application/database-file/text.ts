import texts from "../../../shared/application/database-file-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
export const databaseFileText =
  (language: Language) =>
  (key: keyof typeof texts.en, values: Record<string, string> = {}) =>
    translate(texts, "database-file", language, key, values);
