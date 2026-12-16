import { translate } from "../../translations/runtime";
import texts from "./texts.json";
import type { Language } from "../../labels";
export type NetworkKey = keyof typeof texts.de;
export const networkText =
  (language: Language) =>
  (key: NetworkKey, values: Record<string, string | number> = {}) =>
    translate(texts, "network", language, key, values);

export type NetworkText = ReturnType<typeof networkText>;
