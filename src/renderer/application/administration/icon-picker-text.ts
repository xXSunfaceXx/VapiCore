import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
import texts from "./icon-picker-texts.json";

export type IconPickerKey = keyof typeof texts.de;
export const iconPickerText =
  (language: Language) =>
  (key: IconPickerKey, values: Record<string, string | number> = {}) =>
    translate(texts, "administration", language, key, values);
