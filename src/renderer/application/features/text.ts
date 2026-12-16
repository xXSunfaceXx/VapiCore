import { translate } from "../../translations/runtime";
import texts from "./texts.json";
import type { Language } from "../../labels";
export type FeatureTextKey = keyof typeof texts.de;
export const featureText =
  (language: Language) =>
  (key: FeatureTextKey, values: Record<string, string | number> = {}) =>
    translate(texts, "features", language, key, values);

export type FeatureText = ReturnType<typeof featureText>;
