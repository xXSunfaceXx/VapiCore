import { translate } from "../../translations/runtime";
import texts from "./texts.json";
import type { Language } from "../../labels";
export type AdministrationKey = keyof typeof texts.de;
export const administrationText =
  (language: Language) =>
  (key: AdministrationKey, values: Record<string, string | number> = {}) =>
    translate(texts, "administration", language, key, values);
