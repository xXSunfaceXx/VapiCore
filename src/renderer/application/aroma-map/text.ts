import { translate } from "../../translations/runtime";
import type { Language } from "../../labels";
import originals from "./texts.json";
export type AromaMapTextKey = keyof typeof originals.de;
export const aromaMapText =
  (language: Language) =>
  (key: AromaMapTextKey, values: Record<string, string> = {}) =>
    translate(originals, "aroma-map", language, key, values);
export type AromaMapText = ReturnType<typeof aromaMapText>;
