import { currencyOrEuro } from "../../shared/currency";
import { createAromaMapService } from "./aroma-map-service";
import { recoverDatabaseRestore } from "../database-restore";
import { type BundledLanguage, APP_BUNDLED_LANGUAGE_OPTIONS } from "../../shared/language";
import type { WorkspacePage } from "../../shared/application/workspace-window-contract";
import { createDatabaseFactorService, type FactorFilePort } from "../database-factor/service";
import type { HardwarePort } from "../database-factor/hardware";
import { factorError } from "../database-factor/crypto";
import {
  certificateImportRequestSchema,
  portableCertificateRequestSchema,
  databaseFactorRequestSchema,
  databaseFactorTokenSchema,
  databaseFactorChangeSchema,
  type DatabaseFactorKind
} from "../../shared/application/database-factor-contract";
import { mergePreferenceChanges } from "../../shared/application/preference-patch";
import { canChooseProfile, locationCopySchema } from "../../shared/application/location-contract";
import { DEFAULT_UI_THEME, UI_THEME_PREFERENCES, type UiThemePreference } from "../../shared/ui-theme";
import { catalogQuerySchema } from "../../shared/application/catalog-contract";
import { assertRecipeNameAvailable } from "./recipe-name";
import { createDatabaseImport, DatabaseImportError } from "./database-import";
import { createResetService, SettingsError } from "./reset-service";
import type { createAppImageMenuEntry } from "./appimage-menu-entry";
import { openApplicationLink } from "./application-info";
import { version as applicationVersion } from "../../../package.json";
import { createDiagnosticsService, type DiagnosticsPorts } from "./diagnostics-service";
import { createUpdateService, UpdateServiceError, type UpdateConfiguration } from "./update-service";
import { updateDownloadRequestSchema, updateRunning } from "../../shared/application/update-state-contract";
import { updateSettingsChangeSchema } from "../../shared/application/update-settings-contract";
import {
  handoffUpdateInstallation,
  UpdateInstallationError,
  type UpdateInstallerPort
} from "./update-installation";
import {
  readUpdatePreferences,
  changeUpdatePreferences,
  recordUpdateAttempt,
  automaticUpdateDue
} from "./update-preferences";
import {
  databaseImportPickSchema,
  databaseImportTokenSchema,
  databaseImportCommandSchema
} from "../../shared/application/database-import-contract";
import { createDatabaseFileManager, writeDatabaseFileName } from "./database-file";
import {
  databaseFileRenameSchema,
  DEFAULT_DATABASE_FILENAME
} from "../../shared/application/database-file-contract";
import { ProfileLocationError } from "./profile-location";
import type { ProfileSelection } from "./profile-selection";
import {
  locationPickSchema,
  locationTokenSchema,
  locationCommitSchema,
  type LocationCommit
} from "../../shared/application/location-contract";
import { type PreparedProfileLocation } from "./profile-location";
import { createBackupManager, createBackupScheduler, BackupError } from "./backup-service";
import {
  backupRestoreSchema,
  backupOperationSchema,
  type BackupRestart,
  type BackupRestore
} from "../../shared/application/backup-contract";
import { createTranslationService, TranslationError, type TranslationPorts } from "./translation-service";
import type { TranslationScope } from "../../shared/application/translation-catalog";
import { createStatisticsService } from "./statistics-service";
import { createStatisticsExport } from "./statistics-export";
import { getFeatureState, changeFeature } from "./features-service";
import { getBaseMixContext, commitBaseMix } from "./base-mix-service";
import { readRecipeClipboard } from "./recipe-clipboard";
import { ExchangeError } from "./exchange-error";
import { exportPath } from "./exchange-files";
import { createExchangeService, type ExchangePorts } from "./exchange-service";
import {
  getManufacturerContext,
  changeManufacturer,
  getCategoryAdministration,
  changeCategoryAdministration,
  readCategoryIcons
} from "./administration-service";
import { readWorkspacePreferences } from "../../shared/application/workspace-contract";
import { getShoppingDetails, saveShoppingDetails } from "./shopping-details-service";
import { saveLiquidDetails } from "./liquid-details-service";
import { createNetworkService, readNetworkPermission, NetworkError } from "./network-service";
import { atfUsageSource } from "./atf-usage-service";
import {
  ingredientCurveSettingSchema,
  readAtfUsageCache,
  atfUsageRequestSchema,
  atfUsageCancelSchema
} from "../../shared/application/atf-usage-contract";
import {
  networkPermissionSchema,
  catalogUpdateRequestSchema,
  catalogCancelRequestSchema
} from "../../shared/application/network-contract";
import { getShoppingIntakeContext, commitShoppingIntake } from "./shopping-intake-service";
import { searchCatalog, addCatalogToShopping } from "./catalog-service";
import { hydrateCatalogSeed } from "./catalog-seed";
import { withCatalogIngredientSummaries } from "./catalog-statistics";
import { createInventoryCommands } from "./inventory-commands";
import { applyListAction, listShopping } from "./list-actions-service";
import { addMissingShoppingFlavors } from "./shopping-missing-service";
import { createShoppingMissingJobs } from "./shopping-missing-jobs";
import { getMetadataContext, applyMetadata } from "./metadata-service";
import {
  readCalculatorDefaults,
  writeCalculatorDefaults,
  readCalculatorDraft,
  writeCalculatorDraft
} from "./calculator-state-service";
import { getOutputPackageContext } from "./output-package-service";
import { getRecipeRemixContext, previewRecipeRemix, commitRecipeRemix } from "./recipe-remix-service";
import fs from "node:fs";
import path from "node:path";
import { timingSafeEqual, randomUUID, randomBytes, createHmac } from "node:crypto";
import { z } from "zod";
import {
  recordIdSchema,
  recipeRenameSchema,
  recipeRatingSchema
} from "../../shared/application/calculator-contract";
import { liquidEditSchema } from "../../shared/liquid-inventory";
import { saveCalculation } from "./calculator-service";
import { createPremixStockMixService } from "../premix-stock-mix-service";
import { premixCommandSchema, premixContextSchema } from "../../shared/application/premix-contract";
import { commitPremixMix, previewPremixMix, premixStockIssue } from "./premix-service";
import { DB_VERSION, VapiDB } from "../db";
import { createDbLifecycle } from "../db-lifecycle";
import { createDbBackupService } from "../db-backup-service";
import { completeDbProtectionChange, DB_PROTECTION_WARNING_KEY } from "../db-protection-result";
import { inspectVapiDatabaseFile, VapiDatabaseCompatibilityError } from "../db-profile";
import { createAppRuntimeState } from "../main-runtime-state";
import { FIRST_RUN_PREFS_FILE_NAME } from "../first-run-profile-preferences";
import { createProfileBackupContent } from "./profile-backup-content";
import { buildFirstRunProfilePreferences } from "../first-run-profile-preferences";
import { ensurePrivateDirectorySync, PRIVATE_DIRECTORY_MODE, writePrivateFileAtomic } from "../private-files";
import { ingredientRowSchema, ingredientWriteRowSchema } from "../../shared/contracts/database-records";
import { storedRecipeJsonSchema } from "../../shared/contracts/stored-recipe-payload";
import { encodeUserError, parseUserError } from "../../shared/user-error";
import {
  defaultWorkspacePreferences,
  workspacePreferencesSchema,
  ingredientContextSchema
} from "../../shared/application/workspace-contract";
import {
  totpActivateSchema,
  totpBeginSchema,
  totpCancelSchema,
  totpConfirmSchema,
  totpDisableSchema,
  totpPasswordSchema,
  TOTP_SETUP_PENDING_KEY
} from "../../shared/totp-contract";
import {
  changePasswordSchema,
  newPasswordSchema,
  profileSetupSchema,
  profileUnlockSchema,
  type ProfileFault,
  type ProfileStatus
} from "../../shared/application/profile-contract";
import { createSetupTotp } from "./setup-totp";
import { TOTP_CONFIGURATION_KEY } from "../../shared/totp-contract";

export const PROFILE_DATABASE_FILENAME = DEFAULT_DATABASE_FILENAME;
export const PROFILE_PREFERENCES_KEY = "app_preferences_v1";

export class ProfileServiceError extends Error {
  constructor(readonly code: ProfileFault) {
    super(code);
    this.name = "ProfileServiceError";
  }
}

const parseInput = <Output>(schema: z.ZodType<Output>, input: unknown): Output => {
  const result = schema.safeParse(input);
  if (!result.success) throw new ProfileServiceError("INVALID_INPUT");
  return result.data;
};

const setupMarkerSchema = z
  .object({
    version: z.literal(1),
    completedAt: z.iso.datetime(),
    language: z.enum(APP_BUNDLED_LANGUAGE_OPTIONS),
    theme: z.enum(UI_THEME_PREFERENCES)
  })
  .strict();

const assertRegularFile = (filePath: string) => {
  const stat = fs.lstatSync(filePath, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) throw new ProfileServiceError("PROFILE_INCOMPLETE");
};

export const createProfileService = (options: {
  saveStartupTheme?: (theme: UiThemePreference) => Promise<void>;
  appImageMenuEntry?: ReturnType<typeof createAppImageMenuEntry>;
  desktop?: DesktopPort;
  profileDirectory: string;
  factorFiles?: FactorFilePort;
  factorHardware?: HardwarePort;
  startupRecovery?: PreparedProfileLocation["info"];
  location?: Pick<PreparedProfileLocation, "info" | "verify" | "recovery">;
  selection?: ProfileSelection;
  pickDatabaseFile?: (language: BundledLanguage) => Promise<string | null>;
  pickBackupZip?: (suggestion: { name: string; title: string }) => Promise<string | null>;
  copyTotpSecret?: (secret: string) => void | Promise<void>;
  copyProfilePath?: (value: string) => void | Promise<void>;
  catalogSeedPath?: string;
  exchangePorts?: ExchangePorts;
  translationPorts?: TranslationPorts;
  diagnostics?: {
    directory: string;
    applicationDirectory?: string;
    appVersion: string;
    envEnabled?: boolean;
    ports?: DiagnosticsPorts;
  };
  fetchImpl?: typeof fetch;
  onAtfChanged?: (kind: "data" | "network") => void;
  updates?: UpdateConfiguration;
  onDiagnostic?: (
    event: "database-lifecycle-warning" | "backup-protection-failed" | "backup-create-failed"
  ) => void;
}) => {
  const directory = path.resolve(options.profileDirectory);
  if (!path.isAbsolute(options.profileDirectory) || directory === path.parse(directory).root) {
    throw new ProfileServiceError("PROFILE_UNSAFE_PATH");
  }
  if (options.location && options.location.info.profileDirectory !== directory)
    throw new ProfileServiceError("PROFILE_UNSAFE_PATH");
  const files = createDatabaseFileManager(directory);
  const recovery = options.location?.recovery;
  const databaseImport = createDatabaseImport(directory, recovery);
  const setupTotp = createSetupTotp();
  let databasePicking = false;
  let exportingBackupZip = false;
  const databasePath = () => path.join(directory, files.name());
  const factors = createDatabaseFactorService({
    databasePath,
    files: options.factorFiles,
    hardware: options.factorHardware
  });
  const factorReceiptSecret = randomBytes(32);
  const factorReceipts = new Map<string, { owner: number; digest: string }>();
  let database: VapiDB | null = null;
  let runtime = createAppRuntimeState();
  let initialized = false;
  let setupRequired = false;
  let locationRequired: "missing-directory" | "older-schema" | undefined = options.startupRecovery
    ? "missing-directory"
    : undefined;
  let closing = false;
  let lockedDesktop: DesktopConfiguration | null = null;
  let installation: symbol | null = null;
  let installationEpoch = 0;
  let pending: Promise<unknown> = Promise.resolve();
  let closePromise: Promise<void> | null = null;
  let generation = 0;
  let switching: { ownerId: number; command: LocationCommit } | null = null;
  let selectionPicking = false;
  let selectionEpoch = 0;
  const aromaMap = createAromaMapService();
  const statistics = createStatisticsService();
  const shoppingMissing = createShoppingMissingJobs();
  const resetSelection = () => {
    selectionEpoch += 1;
    aromaMap.reset();
    statistics.reset();
    shoppingMissing.reset();
    options.selection?.reset();
    diagnostics.reset();
    resets.reset();
  };
  let restored: { ownerId: number; command: BackupRestore; status: BackupRestart } | null = null;
  const completedRestores = new Map<string, { ownerId: number; command: BackupRestore }>();
  let protectionWarning: "enable" | "change" | "disable" | undefined;
  const diagnostic = (
    event: "database-lifecycle-warning" | "backup-protection-failed" | "backup-create-failed"
  ) => {
    try {
      diagnostics.record("WARN", event);
      options.onDiagnostic?.(event);
    } catch {
      return;
    }
  };

  const makeLifecycle = () =>
    createDbLifecycle({
      getBaseDir: () => directory,
      getDbFileName: files.name,
      getDb: () => database,
      setDb: (value) => {
        database = value;
      },
      getAppRuntimeState: () => runtime,
      ensureMkdirSync: (target) => {
        ensurePrivateDirectorySync(target);
        return true;
      },
      logWarn: () => diagnostic("database-lifecycle-warning"),
      logError: () => diagnostic("database-lifecycle-warning"),
      formatError: () => "Database operation failed."
    });
  let lifecycle = makeLifecycle();
  const backups = createDbBackupService({
    ...createProfileBackupContent(directory),
    getBaseDir: () => directory,
    getDbFileName: files.name,
    getLanguage: () => workspacePreferences().language,
    getDb: () => database,
    getDbSecurityStatus: () => lifecycle.dbSecurityStatus(),
    getSessionPassword: () => lifecycle.getSessionPassword(),
    readSessionManifest: factors.verifiedSessionManifest,
    closeDb: () => lifecycle.closeDbConnection(),
    initDb: () => lifecycle.initDatabase({ requireExisting: true }),
    getBackupInterval: () => backupManager.interval()
  });

  const backupManager = createBackupManager({
    directory,
    databasePath,
    database: () => requireDatabase(),
    service: backups
  });
  const backupScheduler = createBackupScheduler({
    enabled: () =>
      !closing &&
      !installation &&
      !restored &&
      !switching &&
      Boolean(database) &&
      backupManager.interval() !== "disabled",
    due: () => {
      backupManager.verifyLocation();
      return backups.millisecondsUntilNextBackup();
    },
    run: () => run(() => backupManager.automatic()),
    failed: () => diagnostic("backup-create-failed")
  });

  const recoverBackupProtection = async () => {
    try {
      if (!backups.needsProtection()) return true;
      await backups.recoverProtection();
      protectionWarning = undefined;
      database?.setAppState(DB_PROTECTION_WARNING_KEY, "");
      return true;
    } catch {
      protectionWarning = "change";
      try {
        const mode = backups.pendingMode();
        if (mode === "encrypt") protectionWarning = "enable";
        if (mode === "decrypt") protectionWarning = "disable";
      } catch {
        // An unreadable intent requires manual recovery. Keep the warning.
      }
      diagnostic("backup-protection-failed");
      return false;
    }
  };

  const offerLocationForOlderSchema = (error: unknown) => {
    if (
      !(error instanceof VapiDatabaseCompatibilityError) ||
      error.code !== "older-schema" ||
      !options.location ||
      !options.selection ||
      !canChooseProfile(options.location.info)
    )
      return false;
    locationRequired = "older-schema";
    setupRequired = true;
    initialized = true;
    return true;
  };

  const initialize = async () => {
    await options.location?.verify();
    files.verify();
    if (initialized) return;
    await recoverDatabaseRestore(directory, files.name());
    if (recovery?.pending) {
      setupRequired = true;
      initialized = true;
      return;
    }
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (!stat) {
      setupRequired = true;
      initialized = true;
      return;
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new ProfileServiceError("PROFILE_UNSAFE_PATH");
    const markerPath = path.join(directory, FIRST_RUN_PREFS_FILE_NAME);
    assertRegularFile(markerPath);
    assertRegularFile(databasePath());
    try {
      setupMarkerSchema.parse(JSON.parse(fs.readFileSync(markerPath, "utf8")));
    } catch {
      throw new ProfileServiceError("PROFILE_INCOMPLETE");
    }
    let inspection;
    try {
      inspection = inspectVapiDatabaseFile(databasePath(), DB_VERSION, { access: "write" });
    } catch (error) {
      if (offerLocationForOlderSchema(error)) return;
      throw error;
    }
    const factor = factors.info();
    if (!inspection.encrypted && (factor.kind !== "none" || factor.recovery))
      throw new ProfileServiceError("PROFILE_INCOMPLETE");
    if (!inspection.requiresPassword && lifecycle.dbSecurityStatus().mode === "plain") {
      await lifecycle.initDatabase({ requireExisting: true });
      await recoverBackupProtection();
    }
    setupRequired = false;
    initialized = true;
  };

  const run = <Result>(
    operation: () => Promise<Result> | Result,
    allowRestore = false,
    allowSwitch = false
  ): Promise<Result> => {
    if (closing) return Promise.reject(new ProfileServiceError("PROFILE_CLOSED"));
    if (installation) return Promise.reject(new UpdateInstallationError("UPDATE_INSTALL_BUSY"));
    const expectedGeneration = generation;
    const expectedInstallationEpoch = installationEpoch;
    const next = pending
      .catch(() => undefined)
      .then(async () => {
        if (installation || expectedInstallationEpoch !== installationEpoch)
          throw new UpdateInstallationError("UPDATE_INSTALL_BUSY");
        if (switching && !allowSwitch) throw new ProfileLocationError("LOCATION_RESTART_REQUIRED");
        await initialize();
        if (!allowRestore && (restored || expectedGeneration !== generation))
          throw new BackupError("BACKUP_RESTART_REQUIRED");
        diagnostics.sync(database);
        try {
          return await operation();
        } finally {
          diagnostics.sync(closing || restored || switching ? null : database);
          syncDesktop();
          backupScheduler.schedule();
        }
      });
    pending = next;
    return next;
  };

  const requireDatabase = () => {
    if (setupRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
    return lifecycle.requireDb();
  };

  const readPreferences = (): Record<string, string> => {
    const raw = requireDatabase().getAppState(PROFILE_PREFERENCES_KEY);
    return z.record(z.string(), z.string()).parse(JSON.parse(raw ?? "{}"));
  };

  const workspacePreferences = () => {
    const saved = requireDatabase().getAppState("flat_workspace_v1");
    const preferences = readPreferences();
    const uiScale = readScalePreferences(preferences);
    if (saved) return { ...readWorkspacePreferences(JSON.parse(saved)), uiScale };
    return workspacePreferencesSchema.parse({
      ...defaultWorkspacePreferences(),
      uiScale,
      language: preferences["vapi-lang"] ?? "de",
      theme: preferences["vapi-theme"] ?? DEFAULT_UI_THEME
    });
  };

  const translations = createTranslationService({
    directory,
    ports: options.translationPorts,
    access: (operation) =>
      run(() => {
        requireDatabase();
        return operation();
      }),
    language: () => workspacePreferences().language
  });
  const network = createNetworkService({
    onChanged: options.onAtfChanged,
    onDiagnostic: (event, metadata) =>
      diagnostics.record(
        event === "atf:catalog:completed" || event === "atf:catalog:cancelled" ? "INFO" : "WARN",
        event,
        metadata
      ),
    access: (operation) => run(() => operation(requireDatabase())),
    ensureAllowed: () => {
      if (closing || !readNetworkPermission(requireDatabase()).enabled)
        throw new NetworkError("NETWORK_DISABLED");
    },
    fetchImpl: options.fetchImpl
  });
  const updates = createUpdateService({
    configuration: options.updates,
    openFlatpakDownload: options.exchangePorts?.openExternal,
    pickUpdateArchive: async (name) => {
      if (!options.exchangePorts?.pickExport) throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
      const selected = await options.exchangePorts.pickExport({
        name,
        extension: "tar.gz",
        language: workspacePreferences().language
      });
      return selected === null ? null : exportPath(selected, "tar.gz", directory);
    },
    access: () => {
      if (closing || restored || switching) return { allowed: false, revision: `closed:${generation}` };
      const permission = readNetworkPermission(requireDatabase());
      return { allowed: permission.enabled, revision: `${generation}:${permission.revision}` };
    }
  });
  let automaticCheck = false;
  const updateSettings = () => {
    const preferences = readUpdatePreferences(requireDatabase());
    return {
      configured: updates.getState().phase !== "unconfigured",
      automaticChecks: preferences.automaticChecks,
      interval: preferences.interval,
      source: preferences.source,
      availableSources:
        updates.getState().phase === "unconfigured"
          ? []
          : [options.updates?.primary, options.updates?.mirror].flatMap((source) =>
              source ? [source.provider] : []
            ),
      revision: preferences.revision
    };
  };
  const startUpdates = (automatic: boolean) =>
    run(() => {
      const active = requireDatabase();
      const previous = updates.getState();
      if (
        automatic &&
        (!readNetworkPermission(active).enabled ||
          previous.phase === "unconfigured" ||
          updateRunning(previous) ||
          previous.phase === "downloaded" ||
          !automaticUpdateDue(active))
      )
        return previous;
      const next = updates.startCheck(readUpdatePreferences(active).source);
      automaticCheck = automatic;
      if (next.phase === "checking" && previous.phase !== "checking") {
        try {
          recordUpdateAttempt(active);
        } catch (error) {
          updates.cancel();
          throw error;
        }
      }
      return next;
    });
  const stopNetworkServices = () => {
    network.stop();
    automaticCheck = false;
    updates.reset();
  };

  const diagnostics = createDiagnosticsService({
    directory: options.diagnostics?.directory ?? path.join(directory, "logs"),
    applicationDirectory: options.diagnostics?.applicationDirectory,
    profileDirectory: directory,
    databasePath,
    access: (operation) => run(() => operation(requireDatabase())),
    language: () => workspacePreferences().language,
    nativeTitle: () => translations.nativeText("diagnostics", workspacePreferences().language, "saveReport"),
    appVersion: options.diagnostics?.appVersion ?? applicationVersion,
    envEnabled: options.diagnostics?.envEnabled,
    verifyLocation: options.location?.verify,
    ports: options.diagnostics?.ports
  });
  const rememberStartupTheme = async () => {
    if (!database || !options.saveStartupTheme) return;
    try {
      await options.saveStartupTheme(workspacePreferences().theme);
    } catch {
      // A cosmetic cache failure must not turn a committed database action into an uncertain failure.
      diagnostics.record("WARN", "theme:startup-cache-failed");
    }
  };

  const persistWorkspacePreferences = async (preferences: z.infer<typeof workspacePreferencesSchema>) => {
    requireDatabase();
    if (!(await translations.available(preferences.language)))
      throw new TranslationError("TRANSLATION_CONFLICT");
    const active = requireDatabase();
    active.updatePrivateAppState("flat_workspace_v1", () => {
      const { uiScale, ...workspace } = preferences;
      if (uiScale)
        active.setAppState(
          PROFILE_PREFERENCES_KEY,
          JSON.stringify(writeScalePreferences(readPreferences(), uiScale))
        );
      return { value: JSON.stringify(workspace), result: preferences };
    });
    await rememberStartupTheme();
    return preferences;
  };

  const clearTotpSetupPending = () => {
    const preferences = readPreferences();
    delete preferences[TOTP_SETUP_PENDING_KEY];
    requireDatabase().setAppState(PROFILE_PREFERENCES_KEY, JSON.stringify(preferences));
  };

  const status = (): ProfileStatus => {
    if (restored) return restored.status;
    if (switching) return { phase: "location-switch-pending", operationId: switching.command.operationId };
    if (setupRequired)
      return {
        phase: "setup-required",
        ...(locationRequired
          ? { recovery: locationRequired }
          : recovery?.pending
            ? { recovery: "missing-database" as const }
            : {})
      };
    const factor = factors.info();
    const factorInfo = factor.kind !== "none" || factor.recovery ? { factor } : {};
    if (!database)
      return { phase: "locked", nextStep: lifecycle.totp.required() ? "totp" : "password", ...factorInfo };
    const totp = lifecycle.totp.status();
    const security = lifecycle.dbSecurityStatus();
    const warning = protectionWarning ?? security.backupProtectionWarning;
    return {
      phase: "ready",
      encrypted: security.mode === "encrypted",
      totp,
      totpSetupPending: !totp.enabled && readPreferences()[TOTP_SETUP_PENDING_KEY] === "1",
      ...factorInfo,
      ...(warning ? { backupProtectionWarning: warning } : {})
    };
  };

  const prepareProtectionChange = () => {
    backupManager.verifyLocation();
    factors.verifiedSessionManifest();
    stopNetworkServices();
    exchange.reset();
    translations.reset();
    resetSelection();
  };

  const finishProtectionChange = async (
    kind: "enable" | "change" | "disable",
    updateBackups: () => Promise<void>
  ) => {
    const result = await completeDbProtectionChange({
      status: lifecycle.dbSecurityStatus(),
      kind,
      updateBackups,
      persistWarning: (warning) => requireDatabase().setAppState(DB_PROTECTION_WARNING_KEY, warning ?? ""),
      onError: () => diagnostic("backup-protection-failed")
    });
    protectionWarning = result.backupProtectionWarning;
    return status();
  };

  const verifyCurrentPassword = (password: string) => {
    const expected = Buffer.from(lifecycle.getSessionPassword() ?? "", "utf8");
    const supplied = Buffer.from(factors.derive(password), "utf8");
    try {
      if (!expected.length || supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
        throw new Error(encodeUserError({ code: "DB_UNLOCK_INVALID_PASSWORD" }));
      }
    } finally {
      expected.fill(0);
      supplied.fill(0);
    }
  };

  const exchange = createExchangeService({
    access: (operation) => run(() => operation(requireDatabase())),
    ports: options.exchangePorts,
    profileDirectory: directory,
    catalogSeedPath: options.catalogSeedPath,
    language: () => workspacePreferences().language,
    readAtfRecipe: network.importRecipe
  });
  const exportStatistics = createStatisticsExport({
    access: (operation) => run(() => operation(requireDatabase())),
    pickExport: options.exchangePorts?.pickExport,
    generation: () => generation,
    profileDirectory: directory
  });

  const owner = (ownerId: number) => parseInput(z.number().int().positive(), ownerId);
  const resets = createResetService((action) => {
    if (["flavors", "nicotine", "bases"].includes(action)) network.stopUsage();
  });

  const inventoryAutomationEnabled = () => {
    const settings = JSON.parse(readPreferences()["vapi-settings-v2"] ?? "{}");
    return settings.inventoryAutomationEnabled === true;
  };

  const preferredCurrency = () => {
    const currency = JSON.parse(readPreferences()["vapi-settings-v2"] ?? "{}").currency;
    return currencyOrEuro(currency);
  };

  const readDesktopConfiguration = (): DesktopConfiguration => {
    const values = getRuntimeSettings(requireDatabase()).values;
    const language = workspacePreferences().language;
    return {
      trayEnabled: values.trayEnabled,
      trayIconTone: values.trayIconTone,
      closeToTray: values.closeToTray,
      autoLockEnabled: values.autoLockEnabled,
      autoLockMinutes: values.autoLockMinutes,
      openLabel: translations.nativeText("runtime", language, "open"),
      hideLabel: translations.nativeText("runtime", language, "hide"),
      lockLabel: translations.nativeText("workflow", language, "lock"),
      unlockLabel: translations.nativeText("runtime", language, "unlockApp"),
      lockEnabled: lifecycle.dbSecurityStatus().mode === "encrypted",
      locked: false,
      quitLabel: translations.nativeText("runtime", language, "quit")
    };
  };

  const syncDesktop = () => {
    if (!options.desktop) return { available: false };
    try {
      if (closing || restored || switching || setupRequired) {
        lockedDesktop = null;
        return options.desktop.sync(null);
      }
      if (!database) return options.desktop.sync(lockedDesktop);
      lockedDesktop = null;
      return options.desktop.sync(readDesktopConfiguration());
    } catch {
      try {
        options.desktop.sync(null);
      } catch {
        return { available: false };
      }
      return { available: false };
    }
  };

  const close = () => {
    if (closePromise) return closePromise;
    closing = true;
    factors.dispose();
    factorReceiptSecret.fill(0);
    syncDesktop();
    resetSelection();
    backupScheduler.dispose();
    stopNetworkServices();
    exchange.reset();
    translations.reset();
    closePromise = pending
      .catch(() => undefined)
      .then(async () => {
        setupTotp.dispose();
        databaseImport.clear();
        try {
          await updates.dispose();
        } finally {
          try {
            if (database) {
              await rememberStartupTheme();
              await lifecycle.finalizeDatabaseForShutdown();
            } else lifecycle.totp.dispose();
          } finally {
            await diagnostics.close();
          }
        }
      });
    return closePromise;
  };

  const lockProfile = (allowed?: () => boolean) =>
    run(async () => {
      requireDatabase();
      if (allowed && !allowed()) throw new ProfileServiceError("WORKSPACE_BUSY");
      if (lifecycle.dbSecurityStatus().mode !== "encrypted")
        throw new ProfileServiceError("PROFILE_NOT_ENCRYPTED");
      let traySnapshot: DesktopConfiguration | null = null;
      try {
        if (options.desktop) traySnapshot = readDesktopConfiguration();
      } catch {
        // Cosmetic tray metadata must not prevent the authenticated profile from being locked.
      }
      await rememberStartupTheme();
      if (allowed && !allowed()) throw new ProfileServiceError("WORKSPACE_BUSY");
      stopNetworkServices();
      exchange.reset();
      translations.reset();
      resetSelection();
      await lifecycle.finalizeDatabaseForShutdown();
      factors.reset();
      runtime = createAppRuntimeState();
      lifecycle = makeLifecycle();
      lockedDesktop = traySnapshot?.trayEnabled
        ? {
            trayEnabled: traySnapshot.trayEnabled,
            trayIconTone: traySnapshot.trayIconTone,
            closeToTray: traySnapshot.closeToTray,
            openLabel: traySnapshot.openLabel,
            hideLabel: traySnapshot.hideLabel,
            lockLabel: traySnapshot.lockLabel,
            unlockLabel: traySnapshot.unlockLabel,
            quitLabel: traySnapshot.quitLabel,
            locked: true,
            lockEnabled: false
          }
        : null;
      return status();
    });

  return {
    releaseSetupTotpOwner: (ownerId: number) => {
      setupTotp.releaseOwner(ownerId);
      lifecycle.totp.releaseOwner(ownerId);
      factors.releaseOwner(ownerId);
    },
    releaseAtfUsageOwner: (ownerId: number) => network.stopUsage(owner(ownerId)),
    releaseAromaMapOwner: (ownerId: number) => aromaMap.release(ownerId, true),
    releaseShoppingMissingOwner: (ownerId: number) => shoppingMissing.release(owner(ownerId)),
    beginSetupTotp: (ownerId: number, input?: unknown) =>
      run(() => {
        parseInput(z.undefined(), input);
        if (!setupRequired || locationRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
        return setupTotp.begin(owner(ownerId));
      }),
    confirmSetupTotp: (ownerId: number, input: unknown) =>
      run(() => {
        if (!setupRequired || locationRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
        const request = parseInput(totpConfirmSchema, input);
        return setupTotp.confirm(request.enrollmentId, request.code, owner(ownerId));
      }),
    cancelSetupTotp: (ownerId: number, input: unknown) =>
      run(() => {
        const request = parseInput(totpCancelSchema, input);
        setupTotp.cancel(request.enrollmentId, owner(ownerId));
        return null;
      }),
    copyTotpSecret: (ownerId: number, input: unknown) =>
      run(async () => {
        const request = parseInput(totpCancelSchema, input);
        if (!options.copyTotpSecret || locationRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
        const secret = setupRequired
          ? setupTotp.secret(request.enrollmentId, owner(ownerId))
          : (requireDatabase(), lifecycle.totp.secret(request.enrollmentId, owner(ownerId)));
        await options.copyTotpSecret(secret);
        return null;
      }),
    installUpdate: async (input: unknown, installer: UpdateInstallerPort) => {
      const command = parseInput(updateDownloadRequestSchema, input);
      const request = Symbol("update-installation");
      try {
        return await handoffUpdateInstallation({
          installer,
          handoff: (prepare) =>
            run(async () => {
              requireDatabase();
              installation = request;
              installationEpoch += 1;
              backupScheduler.stop();
              return updates.handoff(command.offerId, prepare);
            }),
          backup: async () => {
            await options.location?.verify();
            await backupManager.create({ operationId: randomUUID() });
            await options.location?.verify();
          },
          close
        });
      } finally {
        if (installation === request && !closing) {
          installation = null;
          backupScheduler.schedule();
          syncDesktop();
        }
      }
    },
    isClosed: () => closing,
    getRuntimeSettings: () =>
      run(() => ({
        ...getRuntimeSettings(requireDatabase()),
        trayAvailable: syncDesktop().available,
        autoLockAvailable: lifecycle.dbSecurityStatus().mode === "encrypted"
      })),
    changeRuntimeSettings: (input: unknown) =>
      run(() => {
        const active = requireDatabase();
        const autoLockAvailable = lifecycle.dbSecurityStatus().mode === "encrypted";
        const result = changeRuntimeSettings(active, input, syncDesktop().available, autoLockAvailable);
        return { ...result, trayAvailable: syncDesktop().available, autoLockAvailable };
      }),
    getApplicationInfo: () =>
      run(() => {
        requireDatabase();
        return {
          version: options.diagnostics?.appVersion ?? applicationVersion,
          menuEntry: options.appImageMenuEntry?.state()
        };
      }),
    writeAppImageMenuEntry: () =>
      run(() => {
        requireDatabase();
        try {
          if (options.appImageMenuEntry) return options.appImageMenuEntry.write();
        } catch {
          // File paths and host errors are private to Main.
        }
        throw new SettingsError("MENU_ENTRY_FAILED");
      }),
    openApplicationLink: (input: unknown) =>
      run(() => {
        if (!readNetworkPermission(requireDatabase()).enabled) throw new NetworkError("NETWORK_DISABLED");
        return openApplicationLink(input, options.exchangePorts?.openExternal);
      }),
    previewDataReset: (ownerId: number, input: unknown) =>
      run(() => resets.preview(requireDatabase(), owner(ownerId), input)),
    commitDataReset: (ownerId: number, input: unknown) =>
      run(() => resets.commit(requireDatabase(), owner(ownerId), input)),
    getDiagnostics: diagnostics.state,
    copyDiagnosticLogPath: diagnostics.copyLogPath,
    changeDiagnostics: diagnostics.change,
    getDiagnosticLog: diagnostics.tail,
    clearDiagnosticLog: diagnostics.clear,
    createDiagnosticReport: diagnostics.generate,
    saveDiagnosticReport: diagnostics.save,
    copyDiagnosticReport: (ownerId: number, input: unknown) => diagnostics.save(ownerId, input, "clipboard"),
    reportRendererDiagnostic: (input: unknown) =>
      !closing && !restored && !switching && Boolean(database) && diagnostics.accept(input),
    recordDiagnostic: diagnostics.record,
    reportIpcFailure: (command: string, code: string, method?: DatabaseFactorKind) => {
      if (!closing && database && !restored && !switching)
        diagnostics.record("WARN", "ipc:handler-failed", {
          channel: "app:" + command,
          ...(method && { method }),
          error: { code }
        });
    },
    pickDatabaseImport: async (ownerId: number, input: unknown) => {
      const command = parseInput(databaseImportPickSchema, input);
      if (!options.pickDatabaseFile || databasePicking) throw new DatabaseImportError("DB_IMPORT_BUSY");
      databasePicking = true;
      const expectedSelection = selectionEpoch;
      try {
        await run(() => {
          owner(ownerId);
          if (locationRequired) throw new ProfileLocationError("LOCATION_UNAVAILABLE");
          if (!setupRequired) throw new ProfileServiceError("PROFILE_ALREADY_EXISTS");
        });
        const filename = await options.pickDatabaseFile(command.language);
        return await run(() => {
          if (!setupRequired || selectionEpoch !== expectedSelection)
            throw new DatabaseImportError("DB_IMPORT_CHANGED");
          if (filename) setupTotp.dispose();
          return databaseImport.preview(ownerId, filename);
        });
      } finally {
        databasePicking = false;
      }
    },
    discardDatabaseImport: (ownerId: number, input: unknown) =>
      run(() => {
        const command = parseInput(databaseImportTokenSchema, input);
        databaseImport.discard(owner(ownerId), command.token);
      }),
    commitDatabaseImport: (ownerId: number, input: unknown) =>
      run(async () => {
        const command = parseInput(databaseImportCommandSchema, input);
        const published = await databaseImport.commit(
          owner(ownerId),
          command,
          async () => {
            await options.location?.verify();
          },
          (manifest) => factors.importPassword(ownerId, command.password ?? "", command.factorToken, manifest)
        );
        if (published) {
          resetSelection();
          files.reload();
          initialized = false;
        }
        await initialize();
        const current = status();
        if (current.phase === "locked" && current.nextStep === "password" && command.password) {
          try {
            await lifecycle.unlockDbWithPassword(
              factors.unlockPassword(ownerId, command.password, command.factorToken)
            );
            await factors.authorized(recoverBackupProtection);
          } catch (error) {
            if (parseUserError(error)?.code !== "DB_TOTP_REQUIRED") throw error;
          }
        }
        return status();
      }),
    pickProfileLocation: async (ownerId: number, input: unknown) => {
      const command = parseInput(locationPickSchema, input);
      const selection = options.selection;
      if (!selection || selectionPicking) throw new ProfileLocationError("LOCATION_CHANGED");
      selectionPicking = true;
      const expectedGeneration = generation;
      const expectedSelection = selectionEpoch;
      try {
        await run(() => {
          owner(ownerId);
          if (!setupRequired) requireDatabase();
        });
        const directory = await selection.pickDirectory(command.language, command.kind);
        return await run(() => {
          if (expectedGeneration !== generation || expectedSelection !== selectionEpoch)
            throw new ProfileLocationError("LOCATION_CHANGED");
          if (!setupRequired) requireDatabase();
          return selection.preview(ownerId, directory, command.kind);
        });
      } finally {
        selectionPicking = false;
      }
    },
    discardProfileLocation: (ownerId: number, input: unknown) =>
      run(() => {
        const command = parseInput(locationTokenSchema, input);
        owner(ownerId);
        if (!options.selection) throw new ProfileLocationError("LOCATION_CHANGED");
        options.selection.discard(ownerId, command.token);
      }),
    commitProfileLocation: (ownerId: number, input: unknown) =>
      run(
        async () => {
          const command = parseInput(locationCommitSchema, input);
          owner(ownerId);
          if (switching) {
            if (
              switching.ownerId !== ownerId ||
              JSON.stringify(switching.command) !== JSON.stringify(command)
            )
              throw new ProfileLocationError("LOCATION_CHANGED");
            return status();
          }
          if (restored || !options.selection) throw new ProfileLocationError("LOCATION_CHANGED");
          if (!setupRequired) requireDatabase();
          await options.selection.commit(
            ownerId,
            command.token,
            setupRequired ? command.setupTheme : undefined
          );
          setupTotp.dispose();
          generation += 1;
          switching = { ownerId, command };
          stopNetworkServices();
          exchange.reset();
          translations.reset();
          backupScheduler.stop();
          return status();
        },
        true,
        true
      ),
    completeProfileSwitch: (ownerId: number, input: unknown) =>
      run(
        async () => {
          const command = parseInput(backupOperationSchema, input);
          owner(ownerId);
          if (
            !switching ||
            switching.ownerId !== ownerId ||
            switching.command.operationId !== command.operationId ||
            !options.selection
          )
            throw new ProfileLocationError("LOCATION_CHANGED");
          await options.selection.verify();
          options.selection.restart();
        },
        true,
        true
      ),
    getDatabaseFile: () =>
      run(() => {
        requireDatabase();
        return files.snapshot();
      }),
    renameDatabaseFile: (ownerId: number, input: unknown) =>
      run(async () => {
        const command = parseInput(databaseFileRenameSchema, input);
        owner(ownerId);
        requireDatabase();
        stopNetworkServices();
        exchange.reset();
        translations.reset();
        resetSelection();
        backupScheduler.stop();
        await backups.waitForIdle();
        return files.rename(ownerId, command, {
          close: () => {
            if (database) {
              database.close();
              database = null;
            }
          },
          open: async () => {
            await lifecycle.initDatabase({ requireExisting: true });
            requireDatabase();
          }
        });
      }),
    getProfileLocation: () => run(() => options.startupRecovery ?? options.location?.info ?? null),
    copyProfileLocation: (input: unknown) =>
      run(async () => {
        requireDatabase();
        const { field } = parseInput(locationCopySchema, input);
        if (!options.location || !options.copyProfilePath)
          throw new ProfileLocationError("LOCATION_UNAVAILABLE");
        await options.copyProfilePath(options.location.info[field]);
        return null;
      }),
    queryAromaMap: (input: unknown, ownerId = 0) =>
      aromaMap.request(input, (operation) => run(() => operation(requireDatabase())), ownerId),
    queryAromaTable: (input: unknown, ownerId = 0) =>
      aromaMap.table(input, (operation) => run(() => operation(requireDatabase())), ownerId),
    cancelAromaMap: (input: unknown, ownerId = 0) => Promise.resolve(aromaMap.cancel(input, ownerId)),
    releaseAromaMap: (input?: unknown, ownerId = 0) => {
      parseInput(z.undefined(), input);
      return Promise.resolve(aromaMap.release(ownerId));
    },
    getAromaMapChoices: (_input?: unknown, ownerId = 0) => {
      const current = aromaMap.captureOwner(ownerId);
      return run(() =>
        current()
          ? aromaMap.choices(requireDatabase(), ownerId)
          : { enabled: true, rows: [], tags: [], tagsLimited: false }
      );
    },
    queryAromaMapDetails: (input: unknown, ownerId = 0) => {
      const current = aromaMap.captureOwner(ownerId);
      return run(() =>
        current()
          ? aromaMap.details(requireDatabase(), input, ownerId)
          : { enabled: true, stale: true, recipes: [], totalRecipes: 0, page: 1, pageSize: 50 as const }
      );
    },
    queryStatistics: (input: unknown) => run(() => statistics.query(requireDatabase(), input)),
    exportStatistics,
    getFeatureState: () => run(() => getFeatureState(requireDatabase())),
    changeFeature: (input: unknown) => run(() => changeFeature(requireDatabase(), input)),
    getBaseMixContext: () =>
      run(() =>
        getBaseMixContext(requireDatabase(), {
          inventoryAutomationEnabled: inventoryAutomationEnabled(),
          currency: preferredCurrency()
        })
      ),
    commitBaseMix: (input: unknown) =>
      run(() =>
        commitBaseMix(requireDatabase(), input, {
          inventoryAutomationEnabled: inventoryAutomationEnabled(),
          currency: preferredCurrency()
        })
      ),
    readRecipeClipboard: () =>
      run(() => {
        requireDatabase();
        if (exchange.isWorking()) throw new ExchangeError("EXCHANGE_BUSY");
        return readRecipeClipboard(options.exchangePorts?.readRecipeClipboard);
      }),
    pickRecipeQrImage: exchange.qr.pick,
    getRecipeQrPreview: exchange.qr.preview,
    copyEntryQr: exchange.qr.copyEntry,
    finishRecipeQr: exchange.qr.finish,
    prepareRecipeInput: exchange.input,
    getRecipeInputProgress: exchange.inputProgress,
    cancelRecipeInput: exchange.cancelInput,
    pickExchangeFile: exchange.pick,
    pickRecipeImportFolder: exchange.folder.pick,
    getRecipeImportFolder: exchange.folder.read,
    stepRecipeImportFolder: exchange.folder.step,
    cancelRecipeImportFolder: exchange.folder.cancel,
    resolveExchangeFile: exchange.resolve,
    getExchangePreview: exchange.read,
    discardExchange: exchange.discard,
    commitExchange: exchange.commit,
    exportExchangeFile: exchange.export,
    saveImportTemplate: exchange.saveTemplate,
    openShoppingLink: exchange.openShop,
    openIngredientLink: exchange.openIngredient,
    stopExchangeOperations: exchange.reset,
    getManufacturerContext: () =>
      run(() => {
        const active = requireDatabase();
        hydrateCatalogSeed(active, options.catalogSeedPath);
        return getManufacturerContext(active);
      }),
    changeManufacturer: (input: unknown) => run(() => changeManufacturer(requireDatabase(), input)),
    getCategoryAdministration: () => run(() => getCategoryAdministration(requireDatabase())),
    changeCategoryAdministration: (input: unknown) =>
      run(() => changeCategoryAdministration(requireDatabase(), input)),
    getOutputPackageContext: (input: unknown) => run(() => getOutputPackageContext(requireDatabase(), input)),
    getRecipeRemixContext: (input: unknown) =>
      run(() =>
        getRecipeRemixContext(
          requireDatabase(),
          parseInput(recordIdSchema, input).id,
          inventoryAutomationEnabled()
        )
      ),
    previewRecipeRemix: (input: unknown) =>
      run(() =>
        previewRecipeRemix(requireDatabase(), input, inventoryAutomationEnabled(), preferredCurrency())
      ),
    commitRecipeRemix: (input: unknown) =>
      run(() => {
        return commitRecipeRemix(requireDatabase(), input, inventoryAutomationEnabled(), preferredCurrency());
      }),
    getPremixContext: (input: unknown) =>
      run(() => {
        const active = requireDatabase();
        const { id } = parseInput(recordIdSchema, input);
        const enabled = active.getRecipePackageManagementStatus().enabled;
        return premixContextSchema.parse({
          setup: createPremixStockMixService({ db: active }).getSetup(id),
          stockIssue: premixStockIssue(active, id),
          inventoryAutomationEnabled: inventoryAutomationEnabled(),
          packageManagementEnabled: enabled,
          currency: preferredCurrency(),
          containers: enabled ? active.listStorageContainers() : []
        });
      }),
    previewPremixMix: (input: unknown) =>
      run(() =>
        previewPremixMix(
          requireDatabase(),
          parseInput(premixCommandSchema, input),
          inventoryAutomationEnabled()
        )
      ),
    commitPremixMix: (input: unknown) =>
      run(() => commitPremixMix(requireDatabase(), input, inventoryAutomationEnabled())),
    applyListAction: (input: unknown) => run(() => applyListAction(requireDatabase(), input)),
    getShoppingIntakeContext: (input: unknown) =>
      run(() => getShoppingIntakeContext(requireDatabase(), input, preferredCurrency())),
    commitShoppingIntake: (input: unknown) =>
      run(() => commitShoppingIntake(requireDatabase(), input, preferredCurrency())),
    stopNetworkRequests: () => {
      exchange.stopInput();
      stopNetworkServices();
    },
    getUpdateState: () =>
      run(() => {
        requireDatabase();
        return updates.getState();
      }),
    getUpdateSettings: () => run(updateSettings),
    changeUpdateSettings: (input: unknown) =>
      run(() => {
        const command = parseInput(updateSettingsChangeSchema, input);
        if (command.automaticChecks && !updateSettings().configured)
          throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
        const current = updateSettings();
        const sourceChanged = command.source !== undefined && command.source !== current.source;
        if (command.source && command.source !== "auto" && !current.availableSources.includes(command.source))
          throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
        if (sourceChanged) {
          const state = updates.getState();
          if (updateRunning(state) || state.phase === "downloaded")
            throw new UpdateServiceError("UPDATE_BUSY");
        }
        changeUpdatePreferences(requireDatabase(), command);
        if (sourceChanged) updates.reset();
        if (!command.automaticChecks && automaticCheck && updates.getState().phase === "checking")
          updates.cancel();
        if (!command.automaticChecks) automaticCheck = false;
        return updateSettings();
      }),
    startUpdateCheck: () => startUpdates(false),
    checkUpdatesAutomatically: () => startUpdates(true),
    startUpdateDownload: (input: unknown) =>
      run(() => {
        requireDatabase();
        automaticCheck = false;
        return updates.startDownload(parseInput(updateDownloadRequestSchema, input).offerId);
      }),
    cancelUpdate: () =>
      run(() => {
        requireDatabase();
        return updates.cancel();
      }),
    getIngredientCurve: (input: unknown) =>
      run(async () => {
        const db = requireDatabase();
        const row = db.getIngredient(parseInput(recordIdSchema, input).id);
        if (!row) throw new ProfileServiceError("INVALID_INPUT");
        const enabled = db.ingredientRecipeCurveEnabled(row.id);
        return {
          name: row.name,
          manufacturer: row.manufacturer,
          enabled,
          hasAtf: row.kind === "Flavor" && Boolean(readAtfUsageCache(row) || atfUsageSource(db, row)),
          distribution: enabled ? await db.ingredientRecipeDistribution(row) : null
        };
      }),
    setIngredientCurve: (input: unknown) =>
      run(() => {
        const { id, enabled } = parseInput(ingredientCurveSettingSchema, input);
        const db = requireDatabase();
        if (!db.getIngredient(id)) throw new ProfileServiceError("INVALID_INPUT");
        db.setIngredientRecipeCurve(id, enabled);
        return null;
      }),
    loadAtfUsage: (ownerId: number, input: unknown) =>
      network.loadUsage(owner(ownerId), parseInput(atfUsageRequestSchema, input)),
    cancelAtfUsage: async (ownerId: number, input: unknown) =>
      network.cancelUsage(owner(ownerId), parseInput(atfUsageCancelSchema, input).requestId),
    getNetworkState: () =>
      run(() => {
        const active = requireDatabase();
        return network.state(active);
      }),
    saveNetworkPermission: (input: unknown) =>
      run(() => {
        const command = parseInput(networkPermissionSchema, input);
        const saved = network.permission(requireDatabase(), command);
        automaticCheck = false;
        updates.reset(command.enabled ? "idle" : "disabled");
        if (!command.enabled) exchange.stopNetworkInput();
        return saved;
      }),
    startCatalogUpdate: (input: unknown) =>
      run(() => {
        const command = parseInput(catalogUpdateRequestSchema, input);
        const active = requireDatabase();
        hydrateCatalogSeed(active, options.catalogSeedPath);
        return network.start(active, command);
      }),
    cancelCatalogUpdate: (input: unknown) =>
      run(() => network.cancel(requireDatabase(), parseInput(catalogCancelRequestSchema, input).jobId)),
    getShoppingDetails: (input: unknown) =>
      run(() => getShoppingDetails(requireDatabase(), input, preferredCurrency())),
    saveShoppingDetails: (input: unknown) =>
      run(() => saveShoppingDetails(requireDatabase(), input, preferredCurrency())),
    listShopping: () => run(() => listShopping(requireDatabase())),
    scanMissingShoppingFlavors: (input: unknown = { requestId: randomUUID() }, ownerId = 0) =>
      shoppingMissing.scan(
        input,
        ownerId,
        (operation) => run(() => operation(requireDatabase())),
        () => !closing && !restored && !switching && Boolean(database)
      ),
    getShoppingMissingProgress: (input: unknown, ownerId = 0) =>
      Promise.resolve(shoppingMissing.progress(input, ownerId)),
    cancelShoppingMissingScan: (input: unknown, ownerId = 0) =>
      Promise.resolve(shoppingMissing.cancel(input, ownerId)),
    addMissingShoppingFlavors: (input: unknown) =>
      run(() =>
        addMissingShoppingFlavors(
          requireDatabase(),
          input,
          () => !closing && !restored && !switching && Boolean(database)
        )
      ),
    searchCatalog: (input: unknown) =>
      run(() => {
        const request = parseInput(catalogQuerySchema, input);
        const active = requireDatabase();
        if (request.source !== "stash") hydrateCatalogSeed(active, options.catalogSeedPath);
        return searchCatalog(active, request);
      }),
    addCatalogToShopping: (input: unknown) => run(() => addCatalogToShopping(requireDatabase(), input)),
    ...createInventoryCommands((operation) => run(() => operation(requireDatabase()))),
    getMetadataContext: (input: unknown) =>
      run(() => getMetadataContext(requireDatabase(), input, preferredCurrency())),
    applyMetadata: (input: unknown) =>
      run(() => applyMetadata(requireDatabase(), input, preferredCurrency())),
    getCalculatorDefaults: () => run(() => readCalculatorDefaults(requireDatabase())),
    saveCalculatorDefaults: (input: unknown) => run(() => writeCalculatorDefaults(requireDatabase(), input)),
    getCalculatorDraft: (page?: WorkspacePage | null) =>
      run(() => readCalculatorDraft(requireDatabase(), page)),
    saveCalculatorDraft: (input: unknown, page?: WorkspacePage | null) =>
      run(() => writeCalculatorDraft(requireDatabase(), input, page)),
    getCalculatorContext: () =>
      run(() => ({
        currency: preferredCurrency(),
        inventoryAutomationEnabled: inventoryAutomationEnabled(),
        recipePackageManagementEnabled: requireDatabase().getRecipePackageManagementStatus().enabled
      })),
    listRecipes: () => run(() => requireDatabase().listRecipes()),
    getRecipe: (input: unknown) =>
      run(() => requireDatabase().getRecipeWithLines(parseInput(recordIdSchema, input).id)),
    listLiquids: () => run(() => requireDatabase().listLiquids()),
    getLiquid: (input: unknown) =>
      run(() => requireDatabase().getLiquidSnapshot(parseInput(recordIdSchema, input).id)),
    saveLiquidDetails: (input: unknown) => run(() => saveLiquidDetails(requireDatabase(), input)),
    editLiquid: (input: unknown) =>
      run(() => requireDatabase().editLiquid(parseInput(liquidEditSchema, input))),
    rateRecipes: (input: unknown) =>
      run(() => {
        const command = parseInput(recipeRatingSchema, input);
        return requireDatabase().bulkUpdateRecipes({ ids: command.ids, patch: { rating: command.rating } });
      }),
    renameRecipe: (input: unknown) =>
      run(() => {
        const command = parseInput(recipeRenameSchema, input);
        const active = requireDatabase();
        return active.runIdempotentMutation("flat-recipe-rename", randomUUID(), command, () => {
          const detail = active.getRecipeWithLines(command.id);
          if (!detail) throw new ProfileServiceError("INVALID_INPUT");
          if (detail.recipe.row_revision !== command.expectedRevision)
            throw new Error("Recipe changed. Please refresh and retry.");
          const payload =
            detail.recipe.payload_json === null
              ? null
              : JSON.parse(storedRecipeJsonSchema.parse(detail.recipe.payload_json));
          const changed = {
            ...detail.recipe,
            name: command.name,
            payload_json:
              payload === null
                ? null
                : JSON.stringify({ ...payload, recipe: { ...payload.recipe, name: command.name } })
          };
          assertRecipeNameAvailable(active, changed);
          return active.saveRecipeEdit(changed, detail.lines);
        });
      }),
    saveCalculation: (input: unknown) =>
      run(() => saveCalculation(requireDatabase(), input, inventoryAutomationEnabled(), preferredCurrency())),
    getStatus: () => run(status, true, true),
    getBackups: () => run(() => backupManager.snapshot()),
    exportDatabaseBackupZip: async (senderCurrent?: () => boolean) => {
      if (!options.pickBackupZip) throw new BackupError("BACKUP_FAILED");
      if (exportingBackupZip) throw new ProfileServiceError("WORKSPACE_BUSY");
      exportingBackupZip = true;
      try {
        const source = await run(() => {
          if (senderCurrent && !senderCurrent()) throw new BackupError("BACKUP_CHANGED");
          const database = requireDatabase();
          return {
            database,
            epoch: selectionEpoch,
            file: files.snapshot(),
            title: translations.nativeText("backups", workspacePreferences().language, "zipTitle")
          };
        });
        const destination = await options.pickBackupZip({
          title: source.title,
          name: path.parse(source.file.name).name + ".zip"
        });
        if (destination === null) return { saved: false };
        return await run(async () => {
          if (
            source.epoch !== selectionEpoch ||
            source.database !== requireDatabase() ||
            source.file.revision !== files.snapshot().revision ||
            (senderCurrent && !senderCurrent())
          )
            throw new BackupError("BACKUP_CHANGED");
          await backupManager.exportZip(destination);
          return { saved: true };
        });
      } finally {
        exportingBackupZip = false;
      }
    },
    saveBackupSettings: (input: unknown) =>
      run(() => {
        const result = backupManager.setInterval(input);
        backupScheduler.stop();
        return result;
      }),
    createBackup: (input: unknown) =>
      run(async () => {
        const result = await backupManager.create(input);
        backupScheduler.stop();
        return result;
      }),
    deleteBackup: (input: unknown) =>
      run(() => {
        const result = backupManager.remove(input);
        backupScheduler.stop();
        return result;
      }),
    restoreBackup: (ownerId: number, input: unknown) =>
      run(async () => {
        const command = parseInput(backupRestoreSchema, input);
        owner(ownerId);
        if (restored) {
          if (restored.ownerId !== ownerId || JSON.stringify(restored.command) !== JSON.stringify(command))
            throw new BackupError("BACKUP_CHANGED");
          return restored.status;
        }
        const completed = completedRestores.get(command.operationId);
        if (completed) {
          if (completed.ownerId !== ownerId || JSON.stringify(completed.command) !== JSON.stringify(command))
            throw new BackupError("BACKUP_CHANGED");
          return status();
        }
        if (completedRestores.size >= 1000) throw new BackupError("BACKUP_FAILED");
        requireDatabase();
        stopNetworkServices();
        exchange.reset();
        translations.reset();
        resetSelection();
        backupScheduler.stop();
        const result = await backupManager.restore(command);
        generation += 1;
        restored = {
          ownerId,
          command,
          status: {
            phase: "restore-pending",
            operationId: command.operationId,
            cleanupRequired: result.cleanupRequired
          }
        };
        return restored.status;
      }, true),
    completeBackupRestore: (ownerId: number, input: unknown) =>
      run(async () => {
        const command = parseInput(backupOperationSchema, input);
        owner(ownerId);
        if (!restored) {
          if (completedRestores.get(command.operationId)?.ownerId === ownerId) return status();
          throw new BackupError("BACKUP_CHANGED");
        }
        if (restored.ownerId !== ownerId || restored.command.operationId !== command.operationId)
          throw new BackupError("BACKUP_CHANGED");
        await lifecycle.finalizeDatabaseForShutdown();
        factors.reset();
        runtime = createAppRuntimeState();
        lifecycle = makeLifecycle();
        protectionWarning = undefined;
        backupManager.reset();
        completedRestores.set(command.operationId, { ownerId, command: restored.command });
        generation += 1;
        restored = null;
        initialized = false;
        await initialize();
        return status();
      }, true),
    getTranslations: translations.snapshot,
    pickTranslation: translations.pick,
    commitTranslation: translations.commit,
    discardTranslation: translations.discard,
    removeTranslation: translations.remove,
    exportTranslationTemplate: translations.export,
    nativeText: (scope: TranslationScope, language: string, key: string) =>
      translations.nativeText(scope, language, key),
    getPreferences: () =>
      run(async () => {
        const preferences = workspacePreferences();
        try {
          if (await translations.available(preferences.language)) return preferences;
        } catch {
          return { ...preferences, language: "en" as const };
        }
        return { ...preferences, language: "en" as const };
      }),
    patchPreferences: (input: unknown) =>
      run(async () => {
        const patch = parseInput(
          z.strictObject({ before: workspacePreferencesSchema, after: workspacePreferencesSchema }),
          input
        );
        const preferences = workspacePreferencesSchema.parse(
          mergePreferenceChanges(patch.before, patch.after, workspacePreferences())
        );
        return persistWorkspacePreferences(preferences);
      }),
    savePreferences: (input: unknown) =>
      run(async () => {
        const preferences = parseInput(workspacePreferencesSchema, input);
        return persistWorkspacePreferences(preferences);
      }),
    getIngredientContext: () =>
      run(() => {
        const active = requireDatabase();
        return ingredientContextSchema.parse({
          categories: active.getCategoryCatalog(),
          categoryIcons: readCategoryIcons(active),
          manufacturers: getManufacturerContext(active).entries.map((row) => row.code),
          storage: active.listStorageContainers(),
          packageManagementEnabled: active.getPackageManagementStatus().enabled
        });
      }),
    setup: (input: unknown, ownerId?: number) =>
      run(async () => {
        if (locationRequired) throw new ProfileLocationError("LOCATION_UNAVAILABLE");
        const setup = parseInput(profileSetupSchema, input);
        resetSelection();
        if (!setupRequired || (fs.existsSync(directory) && !recovery?.pending))
          throw new ProfileServiceError("PROFILE_ALREADY_EXISTS");
        const enrollmentOwner = setup.totpEnrollmentId ? owner(ownerId!) : null;
        const totpConfiguration = setup.totpEnrollmentId
          ? setupTotp.configuration(setup.totpEnrollmentId, enrollmentOwner!)
          : null;
        databaseImport.clear();
        const parent = path.dirname(directory);
        fs.mkdirSync(parent, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
        const temporary = fs.mkdtempSync(path.join(parent, `.${path.basename(directory)}-setup-`));
        try {
          const created = new VapiDB(
            path.join(temporary, setup.databaseFileName ?? PROFILE_DATABASE_FILENAME),
            setup.protection.mode === "encrypted" ? setup.protection.password : null
          );
          try {
            const preferences = buildFirstRunProfilePreferences(setup);
            created.setAppState(
              PROFILE_PREFERENCES_KEY,
              JSON.stringify(setup.uiScale ? writeScalePreferences(preferences, setup.uiScale) : preferences)
            );
            created.setPackageManagementEnabled(setup.packageManagementEnabled);
            created.setRecipePackageManagementEnabled(setup.recipePackageManagementEnabled);
            if (totpConfiguration) created.setAppState(TOTP_CONFIGURATION_KEY, totpConfiguration);
          } finally {
            created.close();
          }
          await writeDatabaseFileName(temporary, setup.databaseFileName ?? PROFILE_DATABASE_FILENAME);
          await writePrivateFileAtomic(
            path.join(temporary, FIRST_RUN_PREFS_FILE_NAME),
            JSON.stringify({
              version: 1,
              completedAt: new Date().toISOString(),
              language: setup.language,
              theme: setup.theme
            })
          );
          if (recovery?.pending) recovery.publish(temporary);
          else {
            if (fs.existsSync(directory)) throw new ProfileServiceError("PROFILE_ALREADY_EXISTS");
            fs.renameSync(temporary, directory);
          }
          files.reload();
        } finally {
          fs.rmSync(temporary, { recursive: true, force: true });
        }
        initialized = false;
        await initialize();
        if (setup.protection.mode === "encrypted")
          await lifecycle.unlockDbWithPassword(
            setup.protection.password,
            setup.totpEnrollmentId
              ? setupTotp.activationCode(setup.totpEnrollmentId, enrollmentOwner!)
              : undefined
          );
        setupTotp.dispose();
        await rememberStartupTheme();
        return status();
      }),
    getDatabaseFactor: () => run(() => factors.info()),
    getDatabaseFactorCapabilities: () => run(() => factors.capabilities()),
    setPortableCertificate: (input: unknown) =>
      run(async () => {
        requireDatabase();
        if (lifecycle.dbSecurityStatus().mode !== "encrypted")
          throw new ProfileServiceError("PROFILE_NOT_ENCRYPTED");
        const request = parseInput(portableCertificateRequestSchema, input);
        backupManager.verifyLocation();
        await factors.setPortableCertificate(request.enabled, request.expectedRevision);
        return status();
      }),
    importOpenPgpCertificate: async (ownerId: number, input: unknown, trusted: () => boolean) => {
      const request = parseInput(certificateImportRequestSchema, input);
      const context = await run(() => {
        owner(ownerId);
        if (!trusted()) return factorError("DB_FACTOR_CHANGED");
        if (Boolean(request.sourceToken) !== setupRequired)
          throw new ProfileServiceError("PROFILE_NOT_READY");
        if (database && lifecycle.dbSecurityStatus().mode !== "encrypted")
          throw new ProfileServiceError("PROFILE_NOT_ENCRYPTED");
        return {
          generation,
          database,
          source: request.sourceToken ? databaseImport.factor(ownerId, request.sourceToken) : undefined
        };
      });
      return factors.importCertificate(
        ownerId,
        request,
        Boolean(context.database),
        () => {
          if (
            !trusted() ||
            closing ||
            restored ||
            switching ||
            installation ||
            context.generation !== generation ||
            context.database !== database
          )
            return factorError("DB_FACTOR_CHANGED");
          if (request.sourceToken) databaseImport.factor(ownerId, request.sourceToken);
        },
        context.source
      );
    },
    prepareDatabaseFactor: async (ownerId: number, input: unknown) => {
      const request = parseInput(databaseFactorRequestSchema, input);
      const expectedGeneration = generation;
      const context = await run(() => {
        owner(ownerId);
        if (request.sourceToken) {
          if (!setupRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
          return { ready: false, source: databaseImport.factor(ownerId, request.sourceToken) };
        }
        if (setupRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
        if (database && lifecycle.dbSecurityStatus().mode !== "encrypted")
          throw new ProfileServiceError("PROFILE_NOT_ENCRYPTED");
        return { ready: Boolean(database), source: undefined };
      });
      const grant = await factors.prepare(
        ownerId,
        request,
        context.ready ? "enroll" : "unlock",
        context.source
      );
      try {
        return await run(() => {
          if (expectedGeneration !== generation || context.ready !== Boolean(database))
            return factorError("DB_FACTOR_CHANGED");
          if (request.sourceToken) databaseImport.factor(ownerId, request.sourceToken);
          return grant;
        });
      } catch (error) {
        factors.cancel(ownerId, grant.token);
        throw error;
      }
    },
    cancelDatabaseFactor: (ownerId: number, input: unknown) =>
      run(() => factors.cancel(owner(ownerId), parseInput(databaseFactorTokenSchema, input).token)),
    changeDatabaseFactor: (ownerId: number, input: unknown) =>
      run(async () => {
        const command = parseInput(databaseFactorChangeSchema, input);
        owner(ownerId);
        const digest = createHmac("sha256", factorReceiptSecret)
          .update(JSON.stringify(command))
          .digest("hex");
        const previous = factorReceipts.get(command.operationId);
        if (previous) {
          if (previous.owner !== ownerId || previous.digest !== digest)
            return factorError("DB_FACTOR_CHANGED");
          return status();
        }
        requireDatabase();
        if (factorReceipts.size >= 1000) return factorError("DB_FACTOR_FAILED");
        if (lifecycle.dbSecurityStatus().mode !== "encrypted")
          throw new ProfileServiceError("PROFILE_NOT_ENCRYPTED");
        verifyCurrentPassword(command.password);
        prepareProtectionChange();
        const keys = await factors.change(
          ownerId,
          command.token,
          command.password,
          command.expectedRevision,
          async (current, next) => {
            await lifecycle.changeDbEncryptionPassword(current, next);
          },
          backups.prepareRekey
        );
        const result = await finishProtectionChange("change", async () => {
          await backups.finishProtection(keys.newKey);
          await factors.authorized();
        });
        factorReceipts.set(command.operationId, { owner: ownerId, digest });
        return result;
      }),
    unlock: (input: unknown, ownerId = 1) =>
      run(async () => {
        const request = parseInput(profileUnlockSchema, input);
        if (database) throw new ProfileServiceError("INVALID_INPUT");
        if (setupRequired) throw new ProfileServiceError("PROFILE_NOT_READY");
        assertRegularFile(databasePath());
        try {
          const key = factors.unlockPassword(owner(ownerId), request.password, request.factorToken);
          await lifecycle.unlockDbWithPassword(key, request.code);
          await factors.authorized(recoverBackupProtection);
        } catch (error) {
          const code = parseUserError(error)?.code;
          if (code !== "DB_TOTP_REQUIRED") {
            if (code !== "DB_TOTP_INVALID" && code !== "DB_TOTP_RATE_LIMITED") factors.reset();
            if (offerLocationForOlderSchema(error)) return status();
            throw error;
          }
        }
        await rememberStartupTheme();
        return status();
      }),
    lock: () => lockProfile(),
    lockAutomatically: (allowed: () => boolean) => lockProfile(allowed),
    listIngredients: () =>
      run(() => {
        const active = requireDatabase();
        return ingredientRowSchema
          .array()
          .parse(withCatalogIngredientSummaries(active, active.listIngredients()));
      }),
    saveIngredients: (input: unknown) =>
      run(() => {
        const active = requireDatabase();
        const rows = parseInput(ingredientWriteRowSchema.array().min(1).max(5000), input);
        return ingredientRowSchema
          .array()
          .parse(withCatalogIngredientSummaries(active, active.saveIngredientEdits(rows)));
      }),
    enableEncryption: (input: unknown) =>
      run(async () => {
        requireDatabase();
        const request = parseInput(newPasswordSchema, input);
        if (lifecycle.dbSecurityStatus().mode === "encrypted") throw new ProfileServiceError("INVALID_INPUT");
        prepareProtectionChange();
        await backups.prepareProtection("encrypt");
        await lifecycle.enableDbEncryption(request.password);
        return finishProtectionChange("enable", () => backups.finishProtection(request.password));
      }),
    changePassword: (input: unknown) =>
      run(async () => {
        requireDatabase();
        const request = parseInput(changePasswordSchema, input);
        prepareProtectionChange();
        const currentKey = factors.derive(request.currentPassword),
          nextKey = factors.derive(request.newPassword);
        verifyCurrentPassword(request.currentPassword);
        if (currentKey !== nextKey) await backups.prepareRekey(currentKey, nextKey);
        await lifecycle.changeDbEncryptionPassword(currentKey, nextKey);
        return finishProtectionChange("change", () => backups.finishProtection(nextKey));
      }),
    disableEncryption: (input: unknown) =>
      run(async () => {
        requireDatabase();
        const request = parseInput(totpPasswordSchema, input);
        if (factors.info().kind !== "none" || factors.info().recovery)
          return factorError("DB_FACTOR_REMOVE_FIRST");
        if (lifecycle.dbSecurityStatus().mode === "plain") {
          if (backups.pendingMode() !== "decrypt") throw new ProfileServiceError("INVALID_INPUT");
          await backups.finishProtection(null, request.password);
          protectionWarning = undefined;
          requireDatabase().setAppState(DB_PROTECTION_WARNING_KEY, "");
          return status();
        }
        verifyCurrentPassword(request.password);
        if (lifecycle.totp.status().enabled)
          throw new Error(encodeUserError({ code: "DB_TOTP_DISABLE_FIRST" }));
        prepareProtectionChange();
        await backups.prepareProtection("decrypt");
        await lifecycle.disableDbEncryption();
        return finishProtectionChange("disable", () => backups.finishProtection(null, request.password));
      }),
    beginTotp: (ownerId: number, input: unknown) =>
      run(() => {
        requireDatabase();
        const request = parseInput(totpBeginSchema, input);
        return lifecycle.totp.begin(factors.derive(request.password), owner(ownerId), request.code);
      }),
    confirmTotp: (ownerId: number, input: unknown) =>
      run(() => {
        requireDatabase();
        const request = parseInput(totpConfirmSchema, input);
        return lifecycle.totp.confirm(request.enrollmentId, request.code, owner(ownerId));
      }),
    activateTotp: (ownerId: number, input: unknown) =>
      run(() => {
        requireDatabase();
        const request = parseInput(totpActivateSchema, input);
        return lifecycle.totp.activate(request.enrollmentId, request.activationId, owner(ownerId));
      }),
    cancelTotp: (ownerId: number, input: unknown) =>
      run(() => {
        requireDatabase();
        const request = parseInput(totpCancelSchema, input);
        lifecycle.totp.cancel(request.enrollmentId, owner(ownerId));
      }),
    disableTotp: (input: unknown) =>
      run(() => {
        requireDatabase();
        const request = parseInput(totpDisableSchema, input);
        clearTotpSetupPending();
        return lifecycle.totp.disable(factors.derive(request.password), request.code);
      }),
    skipTotpSetup: () =>
      run(() => {
        clearTotpSetupPending();
        return status();
      }),
    close
  };
};

export type ProfileService = ReturnType<typeof createProfileService>;

import { getRuntimeSettings, changeRuntimeSettings } from "./runtime-settings-service";
import type { DesktopConfiguration, DesktopPort } from "../../shared/application/runtime-settings-contract";
import { readScalePreferences, writeScalePreferences } from "../../shared/application/scale-contract";
