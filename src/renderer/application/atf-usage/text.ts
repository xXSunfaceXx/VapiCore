import { translate } from "../../translations/runtime";
import texts from "./texts.json";
import type { Language } from "../../labels";
export type AtfUsageKey = keyof typeof texts.de;
export const atfUsageText =
  (language: Language) =>
  (key: AtfUsageKey, values: Record<string, string | number> = {}) =>
    translate(texts, "atf-usage", language, key, values);
