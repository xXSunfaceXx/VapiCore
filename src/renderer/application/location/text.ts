import texts from "../../../shared/application/location-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
export const locationText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string> = {}) =>
    translate(texts, "location", language, key, values);
