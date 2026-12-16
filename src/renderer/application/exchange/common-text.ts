import { translate } from "../../translations/runtime";
import qrTexts from "../../../shared/application/recipe-qr-texts.json";
import { networkText } from "../network/text";
import texts from "../../../shared/application/exchange-texts.json";
import type { Language } from "../../labels";
import type { ProfileErrorCode } from "../../../shared/application/profile-bridge";
import { errorText, type WorkflowText } from "../text";
export type ExchangeTextKey = keyof typeof texts.de;
export const exchangeText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "exchange", language, key, values);

export const recipeQrText =
  (language: Language) =>
  (key: keyof typeof qrTexts.de, values: Record<string, string | number> = {}) =>
    translate(qrTexts, "recipe-qr", language, key, values);

export function exchangeActionError(
  code: ProfileErrorCode,
  language: Language,
  workflow: WorkflowText,
  recipe = false
) {
  const qrKeys = {
    QR_IMAGE_INVALID: "status.qrImportReadFailed",
    QR_IMAGE_LIMIT: "imageLimit",
    QR_NO_CODE: "status.qrImportNoCode",
    QR_UNSUPPORTED: "status.qrImportUnsupportedSource",
    QR_TIMEOUT: "timeout",
    QR_EXPORT_TOO_LARGE: "status.qrExportTooLarge",
    QR_COPY_FAILED: "status.qrCopyFailed"
  } as const;
  if (code in qrKeys) return recipeQrText(language)(qrKeys[code as keyof typeof qrKeys], { max: 1200 });
  if (code === "NETWORK_DISABLED") return networkText(language)("disabled");
  const keys: Partial<Record<ProfileErrorCode, ExchangeTextKey>> = {
    EXCHANGE_UNAVAILABLE: "unavailable",
    EXCHANGE_BUSY: "busy",
    EXCHANGE_EXPIRED: "expired",
    EXCHANGE_FILE_INVALID: "fileInvalid",
    EXCHANGE_FILE_TOO_LARGE: "tooLarge",
    EXCHANGE_FORMAT_INVALID: "errors.importInvalid",
    EXCHANGE_EMPTY: "empty",
    EXCHANGE_STOCK_CONFIRM: "errors.importPackageStockConfirmation",
    EXCHANGE_EXPORT_FAILED: "status.exportFailed",
    SHOP_LINK_INVALID: "linkInvalid",
    SHOP_LINK_FAILED: "linkFailed",
    INGREDIENT_LINK_INVALID: "ingredientLinkInvalid",
    INGREDIENT_LINK_FAILED: "ingredientLinkFailed",
    RECIPE_NAME_EXISTS: "conflicts",
    EXCHANGE_WRONG_KIND: recipe
      ? "status.importIngredientsSelectedForRecipe"
      : "status.importRecipeSelectedForIngredients"
  };
  return keys[code] ? exchangeText(language)(keys[code]!) : errorText(code, workflow);
}
