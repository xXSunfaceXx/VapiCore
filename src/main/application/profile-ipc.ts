import type { WorkspacePage } from "../../shared/application/workspace-window-contract";
import { DiagnosticsError } from "./diagnostics-service";
import { ShoppingMissingCancelled } from "./shopping-missing-service";
import { diagnosticAction, recordActionResult } from "./diagnostic-actions";
import { DatabaseFactorError } from "../database-factor/crypto";
import { storageAccessFault } from "./storage-access-error";
import { applyViewportZoom } from "./viewport";
import { zoomRequestSchema } from "../../shared/application/scale-contract";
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
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import { TrustedSenderRegistry } from "../trusted-ipc";
import { VapiDatabaseCompatibilityError } from "../db-profile";
import { classifyIpcUserError } from "../ipc-user-error";
import { parseRecipeMixStockShortages } from "../../shared/domain/inventory/recipe-mix-stock";
import { ProfileServiceError, type ProfileService } from "./profile-service";
import {
  profileCommands,
  profileChannel,
  type ProfileCommand,
  type ProfileErrorCode
} from "../../shared/application/profile-bridge";

const errorCode = (command: ProfileCommand, error: unknown): ProfileErrorCode => {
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
  if (
    command === "commitPremixMix" &&
    error instanceof Error &&
    /preview changed|liquid bottle|output amount changed/.test(error.message)
  )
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

export const registerProfileIpc = (options: {
  ipcMain: Pick<IpcMain, "handle" | "removeHandler">;
  registry: TrustedSenderRegistry;
  service: ProfileService;
  documentUrl: string;
  draftScope?: (sender: number) => WorkspacePage | null;
  coordinate?: <T>(sender: number, command: ProfileCommand, action: () => Promise<T>) => Promise<T>;
}) => {
  const channels: string[] = [];
  const trusted = (event: IpcMainInvokeEvent) => {
    if (options.registry.assertTrustedSender(event) !== "main") return false;
    const address = new URL(event.senderFrame!.url);
    address.hash = "";
    return address.href === options.documentUrl;
  };
  try {
    for (const command of Object.keys(profileCommands) as ProfileCommand[]) {
      const contract = profileCommands[command];
      const channel = profileChannel(command);
      options.ipcMain.handle(channel, async (event, ...args: unknown[]) => {
        try {
          if (!trusted(event)) return { ok: false, error: { code: "IPC_DENIED" } };
        } catch {
          return { ok: false, error: { code: "IPC_DENIED" } };
        }
        const request = contract.input.safeParse(args[0]);
        if (args.length > 1 || !request.success) return { ok: false, error: { code: "INVALID_INPUT" } };
        const detail = diagnosticAction(command, request.data);
        const record = options.service.recordDiagnostic;
        if (detail && command !== "stepRecipeImportFolder") record?.("INFO", "action:started", detail);
        try {
          const perform = async () => {
            let result: unknown;
            if (command === "getCalculatorDraft") {
              result = await options.service.getCalculatorDraft(options.draftScope?.(event.sender.id));
            } else if (command === "saveCalculatorDraft") {
              result = await options.service.saveCalculatorDraft(
                request.data,
                options.draftScope?.(event.sender.id)
              );
            } else if (command === "setUiZoom") {
              result = applyViewportZoom(event.sender, zoomRequestSchema.parse(request.data));
            } else if (command === "importOpenPgpCertificate") {
              result = await options.service.importOpenPgpCertificate(event.sender.id, request.data, () =>
                trusted(event)
              );
            } else if (command === "exportDatabaseBackupZip") {
              result = await options.service.exportDatabaseBackupZip(() => trusted(event));
            } else if (command === "unlock") {
              result = await options.service.unlock(request.data, event.sender.id);
            } else if (command === "setup") {
              result = await options.service.setup(request.data, event.sender.id);
            } else if (
              command === "queryAromaMap" ||
              command === "queryAromaTable" ||
              command === "cancelAromaMap" ||
              command === "releaseAromaMap" ||
              command === "getAromaMapChoices" ||
              command === "queryAromaMapDetails" ||
              command === "scanMissingShoppingFlavors" ||
              command === "getShoppingMissingProgress" ||
              command === "cancelShoppingMissingScan"
            ) {
              result = await options.service[command](request.data, event.sender.id);
            } else if (
              command === "beginSetupTotp" ||
              command === "prepareDatabaseFactor" ||
              command === "cancelDatabaseFactor" ||
              command === "changeDatabaseFactor" ||
              command === "loadAtfUsage" ||
              command === "cancelAtfUsage" ||
              command === "confirmSetupTotp" ||
              command === "cancelSetupTotp" ||
              command === "copyTotpSecret" ||
              command === "previewDataReset" ||
              command === "commitDataReset" ||
              command === "changeDiagnostics" ||
              command === "clearDiagnosticLog" ||
              command === "createDiagnosticReport" ||
              command === "saveDiagnosticReport" ||
              command === "copyDiagnosticReport" ||
              command === "pickDatabaseImport" ||
              command === "discardDatabaseImport" ||
              command === "commitDatabaseImport" ||
              command === "renameDatabaseFile" ||
              command === "pickProfileLocation" ||
              command === "discardProfileLocation" ||
              command === "commitProfileLocation" ||
              command === "completeProfileSwitch" ||
              command === "restoreBackup" ||
              command === "completeBackupRestore" ||
              command === "beginTotp" ||
              command === "confirmTotp" ||
              command === "activateTotp" ||
              command === "cancelTotp" ||
              command === "pickTranslation" ||
              command === "commitTranslation" ||
              command === "discardTranslation" ||
              command === "removeTranslation"
            ) {
              result = await options.service[command](event.sender.id, request.data);
            } else {
              result = await options.service[command](request.data);
            }
            return result;
          };
          const result = options.coordinate
            ? await options.coordinate(event.sender.id, command, perform)
            : await perform();
          const validated = contract.output.safeParse(command === "cancelTotp" ? null : result);
          if (!validated.success) {
            if (command !== "reportRendererDiagnostic")
              options.service.reportIpcFailure?.(command, "IPC_PROTOCOL_ERROR", detail?.method);
            return { ok: false, error: { code: "IPC_PROTOCOL_ERROR" } };
          }
          if (record && detail) recordActionResult(record, command, detail, validated.data);
          return { ok: true, value: validated.data };
        } catch (error) {
          const code = errorCode(command, error);
          if (
            error instanceof ShoppingMissingCancelled ||
            code === "DB_FACTOR_CANCELLED" ||
            code === "ATF_USAGE_CANCELLED"
          ) {
            if (detail) record?.("INFO", "action:cancelled", detail);
          } else if (command !== "reportRendererDiagnostic") {
            options.service.reportIpcFailure?.(command, code, detail?.method);
          }
          return { ok: false, error: { code } };
        }
      });
      channels.push(channel);
    }
  } catch (error) {
    for (const channel of channels) options.ipcMain.removeHandler(channel);
    throw error;
  }
  return () => {
    for (const channel of channels.splice(0)) options.ipcMain.removeHandler(channel);
  };
};
