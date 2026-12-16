import texts from "../../../shared/application/diagnostics-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
export const diagnosticsText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "diagnostics", language, key, values);
export type DiagnosticsText = ReturnType<typeof diagnosticsText>;
