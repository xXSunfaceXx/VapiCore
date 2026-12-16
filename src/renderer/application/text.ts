import { workflowBundle, type WorkflowKey } from "../../shared/application/workflow-bundle";
import type { ProfileErrorCode } from "../../shared/application/profile-bridge";
import type { Language } from "../labels";
import { translate } from "../translations/runtime";

export type { WorkflowKey } from "../../shared/application/workflow-bundle";
export type WorkflowText = (key: WorkflowKey, values?: Record<string, string | number>) => string;
export const workflowText =
  (language: Language): WorkflowText =>
  (key, values = {}) =>
    translate(workflowBundle, "workflow", language, key, values);

export const errorText = (code: ProfileErrorCode, text: WorkflowText) => {
  const keys: Partial<Record<ProfileErrorCode, WorkflowKey>> = {
    BACKUP_RECOVERY_REQUIRED: "backupRecoveryRequired",
    DB_FACTOR_REQUIRED: "factorRequired",
    DB_FACTOR_INVALID: "factorInvalid",
    DB_FACTOR_CHANGED: "factorChanged",
    DB_FACTOR_UNSUPPORTED: "factorUnsupported",
    DB_FACTOR_CERTIFICATE_CARD: "factorPgpNoCard",
    DB_FACTOR_CERTIFICATE_MISSING: "factorPortableCertificateMissing",
    DB_FACTOR_CERTIFICATE_SIZE: "factorPortableCertificateSize",
    DB_FACTOR_CERTIFICATE_INVALID: "factorCertificateInvalid",
    DB_FACTOR_CERTIFICATE_MISMATCH: "factorCertificateMismatch",
    DB_FACTOR_CERTIFICATE_WRITE: "factorCertificateWrite",
    DB_FACTOR_DEVICE: "factorDevice",
    DB_FACTOR_PGP_UNAVAILABLE: "factorPgpUnavailable",
    DB_FACTOR_PGP_READER: "factorPgpReader",
    DB_FACTOR_PGP_PIN: "factorPgpPin",
    DB_FACTOR_PGP_PIN_BLOCKED: "factorPgpPinBlocked",
    DB_FACTOR_MULTIPLE_DEVICES: "factorMultiple",
    DB_FACTOR_PIN: "factorPinError",
    DB_FACTOR_PIN_BLOCKED: "factorPinBlocked",
    DB_FACTOR_PIN_AUTH_BLOCKED: "factorPinAuthBlocked",
    DB_FACTOR_PIN_NOT_SET: "factorPinNotSet",
    DB_FACTOR_PIN_DIALOG: "factorPinDialogMissing",
    DB_FACTOR_PIN_INPUT: "factorPinInput",
    DB_FACTOR_TIMEOUT: "factorTimeout",
    DB_FACTOR_CANCELLED: "factorCancelled",
    DB_FACTOR_REMOVE_FIRST: "factorRemoveFirst",
    DB_FACTOR_FAILED: "factorFailed",
    SHOPPING_INTAKE_CHANGED: "intakeChanged",
    SHOPPING_INTAKE_MISSING: "intakeMissing",
    SHOPPING_INTAKE_AMBIGUOUS: "intakeAmbiguous",
    CATALOG_UNAVAILABLE: "catalogUnavailable",
    CATALOG_CHANGED: "catalogChanged",
    CATALOG_AMBIGUOUS: "catalogAmbiguous",
    MIX_LEGACY_STOCK_REVIEW: "ui.recipe.legacyPremixStockHint",
    BULK_PACKAGE_MANAGED: "bulkPackageManaged",
    BULK_STORAGE_MANAGED: "bulkStorageManaged",
    STORAGE_CODE_EXISTS: "ui.storageManager.codeExists",
    OUTPUT_PACKAGE_CHANGED: "premixPreviewChanged",
    RECIPE_REMIX_CHANGED: "fieldConflict",
    RECIPE_SOURCE_CHANGED: "recipeSourceChanged",
    RECIPE_COMPOSITION_CHANGED: "recipeCompositionChanged",
    PREMIX_PREVIEW_CHANGED: "premixPreviewChanged",
    MIX_PREMIX_PROFILE_MISSING: "errors.premixProfileMissing",
    MIX_PREMIX_STOCK_EMPTY: "premixStockEmpty",
    MIX_PREMIX_PROFILE_CONFLICT: "errors.premixProfileConflict",
    LOCATION_INVALID: "dataDirectoryUnavailable",
    LOCATION_UNAVAILABLE: "dataDirectoryUnavailable",
    LOCATION_WRITE_FAILED: "dataWriteFailed",
    LOCATION_UNSAFE: "dataDirectoryUnavailable",
    WORKSPACE_BUSY: "workspaceBusy",
    PROFILE_INCOMPLETE: "incomplete",
    PROFILE_UNSAFE_PATH: "incomplete",
    PROFILE_INCOMPATIBLE: "incompatible",
    PROFILE_INVALID_PASSWORD_OR_DAMAGED: "invalidPassword",
    DB_UNLOCK_INVALID_PASSWORD: "invalidPassword",
    DB_TOTP_INVALID: "ui.totp.invalid",
    DB_TOTP_REQUIRED: "ui.totp.required",
    DB_TOTP_RATE_LIMITED: "ui.totp.rateLimited",
    DB_TOTP_ENROLLMENT_EXPIRED: "ui.totp.enrollmentExpired",
    INVALID_INPUT: "invalidFields",
    IPC_DENIED: "disconnected",
    IPC_PROTOCOL_ERROR: "disconnected",
    SHOPPING_DUPLICATE: "errors.shoppingDuplicate",
    WRITE_CONFLICT: "fieldConflict",
    CATEGORY_SELECTION_STALE: "metadataCategoryConflict",
    RECIPE_NAME_EXISTS: "recipeNameExists",
    MIX_STOCK_CONFLICT: "calculationStockMissing",
    MIX_STOCK_REQUIRED: "calculationStockMissing",
    MIX_INVALID: "invalidFields",
    DB_TOTP_DISABLE_FIRST: "ui.totp.disableFirst",
    DB_TOTP_REQUIRES_ENCRYPTION: "ui.totp.requiresEncryption"
  };
  return text(keys[code] ?? "genericError");
};
