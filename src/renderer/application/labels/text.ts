import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
import texts from "./texts.json";

export type LabelKey = keyof typeof texts.de;
export type LabelText = (key: LabelKey, values?: Record<string, string | number>) => string;
export const labelText =
  (language: Language): LabelText =>
  (key, values = {}) =>
    translate(texts, "printing", language, key, values);
