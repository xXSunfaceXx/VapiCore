import texts from "../../../shared/application/translation-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
export const translationText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "translations", language, key, values);
export type TranslationText = ReturnType<typeof translationText>;
