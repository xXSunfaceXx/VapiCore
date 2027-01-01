import { labelTemplatesSchema, changeLabelTemplateSchema, labelPrintJobSchema } from "./label-templates";
import {
  aromaMapDetailsRequestSchema,
  aromaTableRequestSchema,
  aromaTableResultSchema,
  aromaMapResultSchema,
  aromaMapRequestSchema,
  aromaMapCancelSchema,
  aromaMapChoicesSchema,
  aromaMapDetailsSchema
} from "./aroma-map-contract";
import {
  recipeFolderStateSchema,
  recipeFolderStepSchema,
  recipeFolderTokenSchema
} from "./recipe-folder-contract";
import { locationCopySchema } from "./location-contract";
import {
  certificateImportRequestSchema,
  portableCertificateRequestSchema,
  databaseFactorCapabilitiesSchema,
  databaseFactorChangeSchema,
  databaseFactorFaultSchema,
  databaseFactorInfoSchema,
  databaseFactorPreparedSchema,
  databaseFactorRequestSchema,
  databaseFactorTokenSchema
} from "./database-factor-contract";
import {
  shoppingMissingRowsSchema,
  shoppingMissingCommandSchema,
  shoppingMissingResultSchema,
  shoppingMissingRequestSchema,
  shoppingMissingProgressSchema
} from "./shopping-missing-contract";
import {
  diagnosticsStateSchema,
  diagnosticsChangeSchema,
  diagnosticsOperationSchema,
  diagnosticsTailSchema,
  diagnosticsReportSchema,
  diagnosticsSaveSchema,
  rendererDiagnosticSchema,
  diagnosticsFaultSchema
} from "./diagnostics-contract";
import {
  databaseImportPickSchema,
  databaseImportTokenSchema,
  databaseImportPreviewSchema,
  databaseImportCommandSchema,
  databaseImportFaultSchema
} from "./database-import-contract";
import {
  databaseFileStateSchema,
  databaseFileRenameSchema,
  databaseFileFaultSchema
} from "./database-file-contract";
import {
  profileLocationSchema,
  locationFaultSchema,
  locationPickSchema,
  locationTokenSchema,
  locationPreviewSchema,
  locationCommitSchema
} from "./location-contract";
import {
  backupStateSchema,
  backupSettingsSchema,
  backupRestoreSchema,
  backupDeleteSchema,
  backupOperationSchema,
  backupFaultSchema
} from "./backup-contract";
import { translationSnapshotSchema } from "../user-translations";
import {
  translationPickSchema,
  translationTokenSchema,
  translationPreviewSchema,
  translationRemoveSchema,
  translationTemplateSchema,
  translationFaultSchema
} from "./translation-contract";
import {
  statisticsSelectionSchema,
  statisticsResultSchema,
  statisticsExportSchema
} from "./statistics-contract";
import { featureStateSchema, featureChangeSchema } from "./features-contract";
import {
  baseMixContextSchema,
  baseMixCommandSchema,
  baseMixResultSchema,
  baseMixFaultSchema
} from "./base-mix-contract";
import { recipeTextSchema } from "./recipe-input-contract";
import {
  qrImageSchema,
  qrExportRequestSchema,
  qrCopyRequestSchema,
  qrExportPreviewSchema,
  qrFinishSchema
} from "./recipe-qr-contract";
import {
  recipeInputSchema,
  recipeInputRequestSchema,
  recipeInputProgressSchema
} from "./recipe-input-contract";
import {
  pickExchangeSchema,
  exchangeTokenSchema,
  exchangePreviewSchema,
  exchangeSelectionSchema,
  resolveExchangeSchema,
  commitExchangeSchema,
  exchangeResultSchema,
  exchangeExportSchema,
  saveImportTemplateSchema,
  exchangeExportResultSchema,
  savedLinkSchema,
  exchangeFaultSchema
} from "./exchange-contract";
import {
  manufacturerContextSchema,
  manufacturerCommandSchema,
  categoryIconSelectionSchema,
  categoryAdministrationSchema,
  categoryAdministrationCommandSchema
} from "./administration-contract";
import {
  shoppingDetailsRequestSchema,
  shoppingDetailsContextSchema,
  shoppingDetailsCommandSchema
} from "./shopping-details-contract";
import { liquidDetailsCommandSchema } from "./liquid-details-contract";
import {
  ingredientCurveRequestSchema,
  ingredientCurveResultSchema,
  atfUsageRequestSchema,
  atfUsageCancelSchema,
  atfUsageResultSchema,
  atfUsageFaultSchema
} from "./atf-usage-contract";
import {
  networkStateSchema,
  networkPermissionSchema,
  catalogUpdateRequestSchema,
  catalogCancelRequestSchema,
  networkFaultSchema
} from "./network-contract";
import {
  shoppingIntakeRequestSchema,
  shoppingIntakeContextSchema,
  shoppingIntakeCommandSchema,
  shoppingIntakeResultSchema
} from "./shopping-intake-contract";
import {
  catalogQuerySchema,
  catalogResultSchema,
  catalogAddSchema,
  catalogAddedSchema
} from "./catalog-contract";
import {
  packageOwnerSchema,
  packageCommandSchema,
  packageContextSchema,
  packageBatchCommandSchema,
  packageBatchResultSchema
} from "./packages-contract";
import {
  listActionCommandSchema,
  listActionResultSchema,
  shoppingSummarySchema
} from "./list-actions-contract";
import {
  storageCommandSchema,
  storageContextSchema,
  storageCommitSchema,
  storageCommittedSchema
} from "./storage-contract";
import { metadataSelectionSchema, metadataContextSchema, metadataCommandSchema } from "./metadata-contract";
import { calculatorDefaultsSchema, calculatorDraftRecordSchema } from "./calculator-state-contract";
import { outputPackageRequestSchema, outputPackageContextSchema } from "./output-package-contract";
import {
  recipeRemixContextSchema,
  recipeRemixPreviewInputSchema,
  recipeRemixPreviewSchema,
  recipeRemixCommandSchema,
  recipeRemixResultSchema
} from "./recipe-remix-contract";
import { z } from "zod";
import { premixMixPreviewSchema, premixMixResultSchema } from "../contracts/ipc-responses";
import { premixContextSchema, premixCommandSchema, premixCommitSchema } from "./premix-contract";
import { recipeRowSchema } from "../contracts/recipe-records";
import {
  liquidSummarySchema,
  liquidEditSchema,
  liquidRowSchema,
  liquidSnapshotSchema
} from "../liquid-inventory";
import {
  calculatorContextSchema,
  calculationSaveSchema,
  calculationSavedSchema,
  recipeDetailSchema,
  recordIdSchema,
  recipeRenameSchema,
  recipeRatingSchema
} from "./calculator-contract";
import { ingredientRowSchema, ingredientWriteRowSchema } from "../contracts/database-records";
import {
  totpBeginSchema,
  totpCancelSchema,
  totpConfirmSchema,
  totpDisableSchema,
  totpEnrollmentSchema,
  totpPreparedSchema,
  totpActivateSchema,
  totpPasswordSchema,
  totpStatusSchema
} from "../totp-contract";
import { userErrorCodeSchema } from "../user-error";
import { workspacePreferencesSchema, ingredientContextSchema } from "./workspace-contract";
import {
  changePasswordSchema,
  newPasswordSchema,
  profileFaultSchema,
  profileSetupSchema,
  profileStatusSchema,
  profileUnlockSchema
} from "./profile-contract";
import { setupTotpPreparedSchema } from "./setup-totp-contract";

import { zoomRequestSchema, zoomFactorSchema } from "./scale-contract";
import { updateStateSchema, updateDownloadRequestSchema } from "./update-state-contract";
import {
  updateSettingsSchema,
  updateSettingsChangeSchema,
  updateFaultSchema
} from "./update-settings-contract";

export const profileCommands = {
  getUpdateState: { input: z.undefined(), output: updateStateSchema },
  getUpdateSettings: { input: z.undefined(), output: updateSettingsSchema },
  changeUpdateSettings: { input: updateSettingsChangeSchema, output: updateSettingsSchema },
  startUpdateCheck: { input: z.undefined(), output: updateStateSchema },
  checkUpdatesAutomatically: { input: z.undefined(), output: updateStateSchema },
  startUpdateDownload: { input: updateDownloadRequestSchema, output: updateStateSchema },
  cancelUpdate: { input: z.undefined(), output: updateStateSchema },
  setUiZoom: { input: zoomRequestSchema, output: zoomFactorSchema },
  getRuntimeSettings: { input: z.undefined(), output: runtimeStateSchema },
  changeRuntimeSettings: { input: runtimeChangeSchema, output: runtimeStateSchema },
  getApplicationInfo: { input: z.undefined(), output: applicationInfoSchema },
  writeAppImageMenuEntry: { input: z.undefined(), output: z.literal(true) },
  openApplicationLink: { input: applicationLinkSchema, output: z.boolean() },
  openUpdatePage: { input: updatePageSchema, output: z.boolean() },
  previewDataReset: { input: resetRequestSchema, output: resetPreviewSchema },
  commitDataReset: { input: resetTokenSchema, output: resetResultSchema },
  getDiagnostics: { input: z.undefined(), output: diagnosticsStateSchema },
  changeDiagnostics: { input: diagnosticsChangeSchema, output: diagnosticsStateSchema },
  getDiagnosticLog: { input: z.undefined(), output: diagnosticsTailSchema },
  clearDiagnosticLog: { input: diagnosticsOperationSchema, output: diagnosticsStateSchema },
  createDiagnosticReport: { input: z.undefined(), output: diagnosticsReportSchema },
  saveDiagnosticReport: { input: diagnosticsSaveSchema, output: z.boolean() },
  copyDiagnosticReport: { input: diagnosticsSaveSchema, output: z.boolean() },
  copyDiagnosticLogPath: { input: z.undefined(), output: z.null() },
  reportRendererDiagnostic: { input: rendererDiagnosticSchema, output: z.boolean() },
  pickDatabaseImport: { input: databaseImportPickSchema, output: databaseImportPreviewSchema.nullable() },
  discardDatabaseImport: { input: databaseImportTokenSchema, output: z.void() },
  commitDatabaseImport: { input: databaseImportCommandSchema, output: profileStatusSchema },
  getDatabaseFile: { input: z.undefined(), output: databaseFileStateSchema },
  renameDatabaseFile: { input: databaseFileRenameSchema, output: databaseFileStateSchema },
  pickProfileLocation: { input: locationPickSchema, output: locationPreviewSchema.nullable() },
  discardProfileLocation: { input: locationTokenSchema, output: z.void() },
  commitProfileLocation: { input: locationCommitSchema, output: profileStatusSchema },
  completeProfileSwitch: { input: backupOperationSchema, output: z.void() },
  getProfileLocation: { input: z.undefined(), output: profileLocationSchema.nullable() },
  copyProfileLocation: { input: locationCopySchema, output: z.null() },
  getBackups: { input: z.undefined(), output: backupStateSchema },
  saveBackupSettings: { input: backupSettingsSchema, output: backupStateSchema },
  createBackup: { input: backupOperationSchema, output: backupStateSchema },
  exportDatabaseBackupZip: { input: z.undefined(), output: z.object({ saved: z.boolean() }).strict() },
  deleteBackup: { input: backupDeleteSchema, output: backupStateSchema },
  restoreBackup: { input: backupRestoreSchema, output: profileStatusSchema },
  completeBackupRestore: { input: backupOperationSchema, output: profileStatusSchema },
  getTranslations: { input: z.undefined(), output: translationSnapshotSchema },
  pickTranslation: { input: translationPickSchema, output: translationPreviewSchema.nullable() },
  commitTranslation: { input: translationTokenSchema, output: translationSnapshotSchema },
  discardTranslation: { input: translationTokenSchema, output: z.boolean() },
  removeTranslation: { input: translationRemoveSchema, output: translationSnapshotSchema },
  exportTranslationTemplate: { input: translationTemplateSchema, output: z.boolean() },
  queryAromaMap: { input: aromaMapRequestSchema, output: aromaMapResultSchema },
  queryAromaTable: { input: aromaTableRequestSchema, output: aromaTableResultSchema },
  cancelAromaMap: { input: aromaMapCancelSchema, output: z.null() },
  releaseAromaMap: { input: z.void(), output: z.null() },
  getAromaMapChoices: { input: z.void(), output: aromaMapChoicesSchema },
  queryAromaMapDetails: { input: aromaMapDetailsRequestSchema, output: aromaMapDetailsSchema },
  queryStatistics: { input: statisticsSelectionSchema, output: statisticsResultSchema },
  exportStatistics: { input: statisticsExportSchema, output: z.boolean() },
  getFeatureState: { input: z.undefined(), output: featureStateSchema },
  changeFeature: { input: featureChangeSchema, output: featureStateSchema },
  getBaseMixContext: { input: z.undefined(), output: baseMixContextSchema },
  commitBaseMix: { input: baseMixCommandSchema, output: baseMixResultSchema },
  readRecipeClipboard: { input: z.undefined(), output: recipeTextSchema },
  pickRecipeQrImage: { input: z.undefined(), output: qrImageSchema.nullable() },
  getRecipeQrPreview: { input: qrExportRequestSchema, output: qrExportPreviewSchema },
  copyEntryQr: { input: qrCopyRequestSchema, output: z.literal(true) },
  finishRecipeQr: { input: qrFinishSchema, output: z.boolean() },
  prepareRecipeInput: { input: recipeInputSchema, output: exchangePreviewSchema.nullable() },
  getRecipeInputProgress: { input: recipeInputRequestSchema, output: recipeInputProgressSchema.nullable() },
  cancelRecipeInput: { input: recipeInputRequestSchema, output: z.null() },
  pickExchangeFile: { input: pickExchangeSchema, output: exchangeSelectionSchema.nullable() },
  pickRecipeImportFolder: { input: z.undefined(), output: recipeFolderStateSchema.nullable() },
  getRecipeImportFolder: { input: recipeFolderTokenSchema, output: recipeFolderStateSchema },
  stepRecipeImportFolder: { input: recipeFolderStepSchema, output: recipeFolderStateSchema },
  cancelRecipeImportFolder: { input: recipeFolderTokenSchema, output: recipeFolderStateSchema },
  resolveExchangeFile: { input: resolveExchangeSchema, output: exchangePreviewSchema },
  getExchangePreview: { input: exchangeTokenSchema, output: exchangePreviewSchema },
  discardExchange: { input: exchangeTokenSchema, output: z.boolean() },
  commitExchange: { input: commitExchangeSchema, output: exchangeResultSchema },
  saveImportTemplate: { input: saveImportTemplateSchema, output: z.boolean() },
  exportExchangeFile: { input: exchangeExportSchema, output: exchangeExportResultSchema.nullable() },
  openShoppingLink: { input: savedLinkSchema, output: z.boolean() },
  openIngredientLink: { input: savedLinkSchema, output: z.boolean() },
  getManufacturerContext: { input: z.undefined(), output: manufacturerContextSchema },
  changeManufacturer: { input: manufacturerCommandSchema, output: manufacturerContextSchema },
  getCategoryAdministration: { input: z.undefined(), output: categoryAdministrationSchema },
  pickCategoryIcon: { input: z.undefined(), output: categoryIconSelectionSchema },
  changeCategoryAdministration: {
    input: categoryAdministrationCommandSchema,
    output: categoryAdministrationSchema
  },
  getShoppingDetails: { input: shoppingDetailsRequestSchema, output: shoppingDetailsContextSchema },
  saveShoppingDetails: { input: shoppingDetailsCommandSchema, output: shoppingDetailsContextSchema },
  saveLiquidDetails: { input: liquidDetailsCommandSchema, output: liquidSnapshotSchema },
  getIngredientCurve: { input: ingredientCurveRequestSchema, output: ingredientCurveResultSchema },
  loadAtfUsage: { input: atfUsageRequestSchema, output: atfUsageResultSchema },
  cancelAtfUsage: { input: atfUsageCancelSchema, output: z.null() },
  getNetworkState: { input: z.undefined(), output: networkStateSchema },
  saveNetworkPermission: { input: networkPermissionSchema, output: networkStateSchema },
  startCatalogUpdate: { input: catalogUpdateRequestSchema, output: networkStateSchema },
  cancelCatalogUpdate: { input: catalogCancelRequestSchema, output: networkStateSchema },
  getShoppingIntakeContext: { input: shoppingIntakeRequestSchema, output: shoppingIntakeContextSchema },
  commitShoppingIntake: { input: shoppingIntakeCommandSchema, output: shoppingIntakeResultSchema },
  searchCatalog: { input: catalogQuerySchema, output: catalogResultSchema },
  addCatalogToShopping: { input: catalogAddSchema, output: catalogAddedSchema },
  getPackageContext: { input: packageOwnerSchema, output: packageContextSchema },
  changePackage: { input: packageCommandSchema, output: packageContextSchema },
  changePackages: { input: packageBatchCommandSchema, output: packageBatchResultSchema },
  applyListAction: { input: listActionCommandSchema, output: listActionResultSchema },
  listShopping: { input: z.undefined(), output: shoppingSummarySchema.array() },
  scanMissingShoppingFlavors: { input: shoppingMissingRequestSchema, output: shoppingMissingRowsSchema },
  getShoppingMissingProgress: {
    input: shoppingMissingRequestSchema,
    output: shoppingMissingProgressSchema.nullable()
  },
  cancelShoppingMissingScan: { input: shoppingMissingRequestSchema, output: z.null() },
  addMissingShoppingFlavors: { input: shoppingMissingCommandSchema, output: shoppingMissingResultSchema },
  getStorageContext: { input: z.undefined(), output: storageContextSchema },
  changeStorage: { input: storageCommandSchema, output: storageContextSchema },
  commitStorageChange: { input: storageCommitSchema, output: storageCommittedSchema },
  getMetadataContext: { input: metadataSelectionSchema, output: metadataContextSchema },
  applyMetadata: { input: metadataCommandSchema, output: metadataContextSchema },
  getCalculatorDefaults: { input: z.undefined(), output: calculatorDefaultsSchema },
  saveCalculatorDefaults: { input: calculatorDefaultsSchema, output: calculatorDefaultsSchema },
  getCalculatorDraft: { input: z.undefined(), output: calculatorDraftRecordSchema.nullable() },
  saveCalculatorDraft: { input: calculatorDraftRecordSchema, output: calculatorDraftRecordSchema },
  getOutputPackageContext: { input: outputPackageRequestSchema, output: outputPackageContextSchema },
  getRecipeRemixContext: { input: recordIdSchema, output: recipeRemixContextSchema },
  previewRecipeRemix: { input: recipeRemixPreviewInputSchema, output: recipeRemixPreviewSchema },
  commitRecipeRemix: { input: recipeRemixCommandSchema, output: recipeRemixResultSchema },
  getPremixContext: { input: recordIdSchema, output: premixContextSchema },
  previewPremixMix: { input: premixCommandSchema, output: premixMixPreviewSchema },
  commitPremixMix: { input: premixCommitSchema, output: premixMixResultSchema },
  getCalculatorContext: { input: z.undefined(), output: calculatorContextSchema },
  listRecipes: { input: z.undefined(), output: recipeRowSchema.array() },
  getRecipe: { input: recordIdSchema, output: recipeDetailSchema.nullable() },
  saveCalculation: { input: calculationSaveSchema, output: calculationSavedSchema },
  listLiquids: { input: z.undefined(), output: liquidSummarySchema.array() },
  getLiquid: { input: recordIdSchema, output: liquidSnapshotSchema.nullable() },
  editLiquid: { input: liquidEditSchema, output: liquidRowSchema },
  renameRecipe: { input: recipeRenameSchema, output: recipeRowSchema },
  rateRecipes: { input: recipeRatingSchema, output: z.number().int().nonnegative() },
  getStatus: { input: z.undefined(), output: profileStatusSchema },
  getPreferences: { input: z.undefined(), output: workspacePreferencesSchema },
  getLabelTemplates: { input: z.undefined(), output: labelTemplatesSchema },
  changeLabelTemplate: { input: changeLabelTemplateSchema, output: labelTemplatesSchema },
  printLabels: { input: labelPrintJobSchema, output: z.boolean() },
  patchPreferences: {
    input: z.strictObject({ before: workspacePreferencesSchema, after: workspacePreferencesSchema }),
    output: workspacePreferencesSchema
  },
  savePreferences: { input: workspacePreferencesSchema, output: workspacePreferencesSchema },
  getIngredientContext: { input: z.undefined(), output: ingredientContextSchema },
  setup: { input: profileSetupSchema, output: profileStatusSchema },
  beginSetupTotp: { input: z.undefined(), output: totpEnrollmentSchema },
  confirmSetupTotp: { input: totpConfirmSchema, output: setupTotpPreparedSchema },
  cancelSetupTotp: { input: totpCancelSchema, output: z.null() },
  copyTotpSecret: { input: totpCancelSchema, output: z.null() },
  unlock: { input: profileUnlockSchema, output: profileStatusSchema },
  getDatabaseFactor: { input: z.undefined(), output: databaseFactorInfoSchema },
  getDatabaseFactorCapabilities: { input: z.undefined(), output: databaseFactorCapabilitiesSchema },
  setPortableCertificate: { input: portableCertificateRequestSchema, output: profileStatusSchema },
  importOpenPgpCertificate: {
    input: certificateImportRequestSchema,
    output: z
      .string()
      .regex(/^(?:[A-F0-9]{40}|[A-F0-9]{64})$/)
      .nullable()
  },
  prepareDatabaseFactor: { input: databaseFactorRequestSchema, output: databaseFactorPreparedSchema },
  cancelDatabaseFactor: { input: databaseFactorTokenSchema, output: z.null() },
  changeDatabaseFactor: { input: databaseFactorChangeSchema, output: profileStatusSchema },
  lock: { input: z.undefined(), output: profileStatusSchema },
  listIngredients: { input: z.undefined(), output: ingredientRowSchema.array() },
  saveIngredients: {
    input: ingredientWriteRowSchema.array().min(1).max(5000),
    output: ingredientRowSchema.array()
  },
  enableEncryption: { input: newPasswordSchema, output: profileStatusSchema },
  changePassword: { input: changePasswordSchema, output: profileStatusSchema },
  disableEncryption: { input: totpPasswordSchema, output: profileStatusSchema },
  beginTotp: { input: totpBeginSchema, output: totpEnrollmentSchema },
  confirmTotp: { input: totpConfirmSchema, output: totpPreparedSchema },
  activateTotp: { input: totpActivateSchema, output: totpStatusSchema },
  cancelTotp: { input: totpCancelSchema, output: z.null() },
  disableTotp: { input: totpDisableSchema, output: totpStatusSchema },
  skipTotpSetup: { input: z.undefined(), output: profileStatusSchema }
} as const;

export type ProfileCommand = keyof typeof profileCommands;
export const profileChannel = (command: ProfileCommand) => `vapicore:profile:${command}`;
export const profileErrorSchema = z
  .object({
    code: z.union([
      updateFaultSchema,
      settingsFaultSchema,
      runtimeFaultSchema,
      diagnosticsFaultSchema,
      databaseFileFaultSchema,
      databaseImportFaultSchema,
      backupFaultSchema,
      locationFaultSchema,
      translationFaultSchema,
      baseMixFaultSchema,
      exchangeFaultSchema,
      atfUsageFaultSchema,
      networkFaultSchema,
      profileFaultSchema,
      databaseFactorFaultSchema,
      userErrorCodeSchema,
      z.enum([
        "PROFILE_INCOMPATIBLE",
        "PROFILE_INVALID_PASSWORD_OR_DAMAGED",
        "IPC_DENIED",
        "RECIPE_NAME_EXISTS",
        "PREMIX_PREVIEW_CHANGED",
        "OUTPUT_PACKAGE_CHANGED",
        "RECIPE_REMIX_CHANGED",
        "RECIPE_SOURCE_CHANGED",
        "RECIPE_COMPOSITION_CHANGED",
        "BULK_PACKAGE_MANAGED",
        "BULK_STORAGE_MANAGED",
        "STORAGE_CODE_EXISTS",
        "SHOPPING_INTAKE_CHANGED",
        "SHOPPING_INTAKE_MISSING",
        "SHOPPING_INTAKE_AMBIGUOUS",
        "CATALOG_UNAVAILABLE",
        "CATALOG_CHANGED",
        "CATALOG_AMBIGUOUS",
        "IPC_PROTOCOL_ERROR"
      ])
    ])
  })
  .strict();
export type ProfileErrorCode = z.infer<typeof profileErrorSchema>["code"];
export type ProfileResult<Value> =
  | { ok: true; value: Value }
  | { ok: false; error: { code: ProfileErrorCode } };
export type ProfileBridge = {
  [Command in ProfileCommand]: (
    ...args: z.input<(typeof profileCommands)[Command]["input"]> extends undefined
      ? []
      : [z.input<(typeof profileCommands)[Command]["input"]>]
  ) => Promise<ProfileResult<z.output<(typeof profileCommands)[Command]["output"]>>>;
};

export const createProfileBridge = (
  invoke: (channel: string, input: unknown) => Promise<unknown>
): ProfileBridge => {
  const entries = Object.entries(profileCommands).map(([name, contract]) => [
    name,
    async (input: unknown) => {
      const request = contract.input.safeParse(input);
      if (!request.success) return { ok: false, error: { code: "INVALID_INPUT" } };
      try {
        const response = await invoke(profileChannel(name as ProfileCommand), request.data);
        const envelope = z
          .discriminatedUnion("ok", [
            z.object({ ok: z.literal(true), value: contract.output }).strict(),
            z.object({ ok: z.literal(false), error: profileErrorSchema }).strict()
          ])
          .safeParse(response);
        return envelope.success ? envelope.data : { ok: false, error: { code: "IPC_PROTOCOL_ERROR" } };
      } catch {
        return { ok: false, error: { code: "PROFILE_OPERATION_FAILED" } };
      }
    }
  ]);
  return Object.freeze(Object.fromEntries(entries)) as ProfileBridge;
};
import {
  resetRequestSchema,
  resetTokenSchema,
  resetPreviewSchema,
  resetResultSchema,
  applicationLinkSchema,
  updatePageSchema,
  applicationInfoSchema,
  settingsFaultSchema
} from "./settings-contract";

import { runtimeStateSchema, runtimeChangeSchema, runtimeFaultSchema } from "./runtime-settings-contract";
