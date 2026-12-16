import texts from "../../../shared/application/import-template-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";

export type ImportTemplateTextKey = keyof typeof texts.de;
export const importTemplateText =
  (language: Language) =>
  (key: ImportTemplateTextKey, values: Record<string, string | number> = {}) =>
    translate(texts, "import-template", language, key, values);
