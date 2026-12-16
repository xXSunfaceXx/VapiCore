import { translate } from "../../translations/runtime";
import texts from "./texts.json";
import type { Language } from "../../labels";
export type ColorKey = keyof typeof texts.de;
export const colorText =
  (language: Language) =>
  (key: ColorKey, values: Record<string, string | number> = {}) =>
    translate(texts, "colors", language, key, values);

export type ColorText = ReturnType<typeof colorText>;
