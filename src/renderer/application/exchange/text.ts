import { translate } from "../../translations/runtime";
import inputTexts from "../../../shared/application/recipe-input-texts.json";
import type { Language } from "../../labels";
import type { ProfileErrorCode } from "../../../shared/application/profile-bridge";
import type { WorkflowText } from "../text";
import { importTemplateText } from "../import-templates/text";
import { exchangeActionError } from "./common-text";
export { exchangeText, recipeQrText, type ExchangeTextKey } from "./common-text";

export function exchangeError(
  code: ProfileErrorCode,
  language: Language,
  workflow: WorkflowText,
  recipe = false
) {
  if (code === "EXCHANGE_TEMPLATE_COLUMNS_INVALID")
    return importTemplateText(language)("templateColumnsInvalid");
  if (code === "EXCHANGE_TEMPLATE_VALUES_INVALID")
    return importTemplateText(language)("templateValuesInvalid");
  const templateKeys = {
    EXCHANGE_TEMPLATE_STORAGE_AMBIGUOUS: "storageAmbiguous",
    EXCHANGE_TEMPLATE_STORAGE_INVALID: "storageInvalid",
    EXCHANGE_TEMPLATE_PACKAGES_EXIST: "storagePackagesExist",
    EXCHANGE_TEMPLATE_STORAGE_STOCK_REQUIRED: "storageStockRequired"
  } as const;
  if (code in templateKeys)
    return importTemplateText(language)(templateKeys[code as keyof typeof templateKeys]);
  const inputKeys = {
    RECIPE_CLIPBOARD_EMPTY: "ui.recipeImport.clipboardEmpty",
    RECIPE_CLIPBOARD_FAILED: "ui.recipeImport.clipboardFailed",
    RECIPE_CLIPBOARD_LIMIT: "clipboardLimit",
    EXCHANGE_SOURCE_INVALID: "invalidSource",
    EXCHANGE_ATF_TIMEOUT: "timeout",
    EXCHANGE_ATF_FAILED: "atfFailed",
    EXCHANGE_ATF_RATE_LIMIT: "rateLimit",
    EXCHANGE_BATCH_TOO_LARGE: "batchTooLarge"
  } as const;
  if (code in inputKeys) return recipeInputText(language)(inputKeys[code as keyof typeof inputKeys]);
  return exchangeActionError(code, language, workflow, recipe);
}

export const recipeInputText =
  (language: Language) =>
  (key: keyof typeof inputTexts.de, values: Record<string, string | number> = {}) =>
    translate(inputTexts, "recipe-input", language, key, values);
