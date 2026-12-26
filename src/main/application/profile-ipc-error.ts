import { DiagnosticsError } from "./diagnostics-service";
import { DatabaseFactorError } from "../database-factor/crypto";
import { storageAccessFault } from "./storage-access-error";
import { SettingsError } from "./reset-service";
import { RuntimeSettingsError } from "./runtime-settings-service";
import { DatabaseImportError } from "./database-import";
import { DatabaseFileError } from "./database-file";
import { ProfileLocationError } from "./profile-location";
import { DatabaseRestoreRecoveryError } from "../database-restore";
import { BackupError } from "./backup-service";
import { TranslationFileError } from "../user-translation-service";
import { TranslationError } from "./translation-service";
import { BaseMixError } from "./base-mix-service";
import { ListActionError } from "./list-actions-service";
import { ExchangeError } from "./exchange-error";
import { NetworkError } from "./network-service";
import { UpdateServiceError } from "./update-service";
import { UpdateTransportError } from "./update-transport";
import { UpdateDownloadError } from "./update-download";
import { UpdateVerificationError } from "./update-verification";
import { AtfUsageError } from "./atf-usage-service";
import { VapiDatabaseCompatibilityError } from "../db-profile";
import { classifyIpcUserError } from "../ipc-user-error";
import { MixPreviewChangedError } from "../mix-preview-error";
import { parseRecipeMixStockShortages } from "../../shared/domain/inventory/recipe-mix-stock";
import { ProfileServiceError } from "./profile-command-context";
import type { ProfileCommand, ProfileErrorCode } from "../../shared/application/profile-bridge";

export const profileIpcErrorCode = (command: ProfileCommand, error: unknown): ProfileErrorCode => {
  if (error instanceof DatabaseRestoreRecoveryError) return error.code;
  if (error instanceof DatabaseFactorError) return error.code;
  if (error instanceof UpdateServiceError) return error.code;
  if (error instanceof UpdateTransportError)
    return error.code === "UPDATE_NETWORK_DISABLED" ? "NETWORK_DISABLED" : "UPDATE_FAILED";
  if (error instanceof UpdateDownloadError)
    return error.code === "UPDATE_CLEANUP_FAILED" ? "UPDATE_CLEANUP_FAILED" : "UPDATE_FAILED";
  if (error instanceof UpdateVerificationError) return "UPDATE_FAILED";
  const storageFault = storageAccessFault(error);
  if (storageFault) return storageFault;
  if (error instanceof RuntimeSettingsError) return error.code;
  if (error instanceof SettingsError) return error.code;
  if (error instanceof DiagnosticsError) return error.code;
  if (error instanceof DatabaseImportError) return error.code;
  if (error instanceof DatabaseFileError) return error.code;
  if (error instanceof ProfileLocationError) return error.code;
  if (error instanceof BackupError || error instanceof ProfileServiceError) return error.code;
  if (
    [
      "getBackups",
      "saveBackupSettings",
      "createBackup",
      "exportDatabaseBackupZip",
      "deleteBackup",
      "restoreBackup",
      "completeBackupRestore"
    ].includes(command)
  )
    return classifyIpcUserError("backup:local", error)?.code ?? "BACKUP_FAILED";
  if (error instanceof ListActionError) return error.code;
  if (error instanceof BaseMixError) return error.code;
  if (
    (command === "changeManufacturer" || command === "changeCategoryAdministration") &&
    error instanceof Error &&
    error.message === "Invalid administration change."
  )
    return "INVALID_INPUT";
  if (
    command === "changeCategoryAdministration" &&
    error instanceof Error &&
    ["Invalid category image.", "Invalid category icon."].includes(error.message)
  )
    return "INVALID_INPUT";
  if (error instanceof ExchangeError) return error.code;
  if (error instanceof AtfUsageError) return error.code;
  if (
    (command === "getShoppingIntakeContext" || command === "commitShoppingIntake") &&
    error instanceof Error &&
    ["SHOPPING_INTAKE_CHANGED", "SHOPPING_INTAKE_MISSING", "SHOPPING_INTAKE_AMBIGUOUS"].includes(
      error.message
    )
  )
    return error.message as ProfileErrorCode;
  if (
    (command === "searchCatalog" || command === "addCatalogToShopping") &&
    error instanceof Error &&
    (error.message === "CATALOG_UNAVAILABLE" ||
      error.message === "CATALOG_CHANGED" ||
      error.message === "CATALOG_AMBIGUOUS")
  )
    return error.message;
  if (
    (command === "changeStorage" || command === "commitStorageChange") &&
    error instanceof Error &&
    error.message === "STORAGE_CODE_EXISTS"
  )
    return "STORAGE_CODE_EXISTS";
  if (command === "applyMetadata" && error instanceof Error && error.message === "BULK_STORAGE_MANAGED")
    return "BULK_STORAGE_MANAGED";
  if (command === "applyMetadata" && error instanceof Error && error.message === "BULK_PACKAGE_MANAGED")
    return "BULK_PACKAGE_MANAGED";
  if (command === "commitPremixMix" && error instanceof MixPreviewChangedError)
    return "PREMIX_PREVIEW_CHANGED";
  if (
    error instanceof Error &&
    (error.message === "OUTPUT_PACKAGE_CHANGED" || error.message === "RECIPE_REMIX_CHANGED")
  )
    return error.message;
  if (
    (command === "saveCalculation" || command === "commitRecipeRemix" || command === "previewRecipeRemix") &&
    error instanceof Error &&
    error.message === "RECIPE_SOURCE_CHANGED"
  )
    return "RECIPE_SOURCE_CHANGED";
  if (
    command === "saveCalculation" &&
    error instanceof Error &&
    error.message === "RECIPE_COMPOSITION_CHANGED"
  )
    return "RECIPE_COMPOSITION_CHANGED";
  if (
    (command === "saveCalculation" || command === "commitRecipeRemix") &&
    parseRecipeMixStockShortages(error)
  )
    return "MIX_STOCK_CONFLICT";
  if (
    (command === "saveCalculation" || command === "renameRecipe" || command === "commitExchange") &&
    error instanceof Error &&
    error.message === "RECIPE_NAME_EXISTS"
  )
    return "RECIPE_NAME_EXISTS";
  if (error instanceof TranslationError) return error.code;
  if (error instanceof TranslationFileError) {
    return (
      {
        invalid: "TRANSLATION_INVALID",
        io: "TRANSLATION_IO",
        limit: "TRANSLATION_LIMIT",
        conflict: "TRANSLATION_CONFLICT"
      } as const
    )[error.reason];
  }
  if (error instanceof NetworkError) return error.code;
  if (
    [
      "getTranslations",
      "pickTranslation",
      "commitTranslation",
      "discardTranslation",
      "removeTranslation",
      "exportTranslationTemplate"
    ].includes(command)
  )
    return classifyIpcUserError("translations:local", error)?.code ?? "PROFILE_OPERATION_FAILED";
  if (error instanceof VapiDatabaseCompatibilityError) {
    return error.code === "invalid-password-or-corrupt"
      ? "PROFILE_INVALID_PASSWORD_OR_DAMAGED"
      : "PROFILE_INCOMPATIBLE";
  }
  if (
    [
      "getUpdateState",
      "getUpdateSettings",
      "changeUpdateSettings",
      "startUpdateCheck",
      "checkUpdatesAutomatically",
      "startUpdateDownload",
      "cancelUpdate"
    ].includes(command)
  )
    return "UPDATE_FAILED";
  if (["commitBaseMix", "getBaseMixContext", "readRecipeClipboard"].includes(command))
    return "PROFILE_OPERATION_FAILED";
  if (
    [
      "getCalculatorDraft",
      "saveCalculatorDraft",
      "getCalculatorDefaults",
      "saveCalculatorDefaults",
      "getCalculatorContext"
    ].includes(command)
  )
    return classifyIpcUserError("calculator:state", error)?.code ?? "PROFILE_OPERATION_FAILED";
  if (command === "searchCatalog" || command === "addCatalogToShopping") return "PROFILE_OPERATION_FAILED";
  if (command === "getShoppingIntakeContext" || command === "commitShoppingIntake")
    return "PROFILE_OPERATION_FAILED";
  if (command === "openIngredientLink" || command === "openShoppingLink")
    return classifyIpcUserError("db:saved-link", error)?.code ?? "PROFILE_OPERATION_FAILED";
  if (command === "changePackages" || command === "changePackage" || command === "getPackageContext")
    return classifyIpcUserError("db:packages", error)?.code ?? "PROFILE_OPERATION_FAILED";
  const originalChannel =
    command === "getPremixContext" || command === "previewPremixMix" || command === "commitPremixMix"
      ? "premix:mix:commit"
      : command === "saveCalculation" || command === "commitRecipeRemix" || command === "previewRecipeRemix"
        ? "recipe:save-and-mix"
        : command === "renameRecipe"
          ? "db:recipe:save"
          : command === "saveIngredients"
            ? "db:ingredients:upsert"
            : command === "unlock"
              ? "app:db-security:unlock"
              : "app:db-security:operation";
  const dataChannel =
    command === "queryStatistics" ||
    command === "queryAromaMap" ||
    command === "queryAromaTable" ||
    command === "getAromaMapChoices" ||
    command === "queryAromaMapDetails" ||
    command === "cancelAromaMap" ||
    command === "releaseAromaMap"
      ? "statistics:query"
      : command === "getFeatureState" || command === "changeFeature"
        ? "db:inventory-config"
        : command === "getShoppingDetails" || command === "saveShoppingDetails"
          ? "db:shopping:details"
          : command === "saveLiquidDetails"
            ? "liquid:edit"
            : command === "applyListAction" ||
                command === "scanMissingShoppingFlavors" ||
                command === "addMissingShoppingFlavors"
              ? "db:lists:apply"
              : originalChannel;
  return classifyIpcUserError(dataChannel, error)?.code ?? "PROFILE_OPERATION_FAILED";
};
