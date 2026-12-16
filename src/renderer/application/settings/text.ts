import texts from "../../../shared/application/settings-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
export const settingsText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "settings", language, key, values);
export type SettingsText = ReturnType<typeof settingsText>;
