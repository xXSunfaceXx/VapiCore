export const FIRST_RUN_PREFS_FILE_NAME = "vapicore.first-run.json";

import type { AppPreferencesMap } from "../shared/types";
import type { AppLanguageCode } from "../shared/language";
import type { UiThemePreference } from "../shared/ui-theme";

type MainWindowBootstrapPrefs = {
  language: AppLanguageCode;
  theme: UiThemePreference;
  networkEnabled: boolean;
  inventoryAutomationEnabled: boolean;
  packageManagementEnabled: boolean;
  recipePackageManagementEnabled: boolean;
  statisticsEnabled: boolean;
  aromaMapEnabled?: boolean;
  totpSetupAfterSetup?: boolean;
};

import { TOTP_SETUP_PENDING_KEY } from "../shared/totp-contract";

const APP_PREFS_KEY_LANGUAGE = "vapi-lang";
const APP_PREFS_KEY_THEME = "vapi-theme";
const APP_SETTINGS_STORAGE_KEY = "vapi-settings-v2";

export const buildFirstRunProfilePreferences = (
  preferences: MainWindowBootstrapPrefs
): AppPreferencesMap => ({
  [APP_PREFS_KEY_LANGUAGE]: preferences.language,
  [APP_PREFS_KEY_THEME]: preferences.theme,
  ...(preferences.totpSetupAfterSetup ? { [TOTP_SETUP_PENDING_KEY]: "1" } : {}),
  [APP_SETTINGS_STORAGE_KEY]: JSON.stringify({
    settingsRevision: 2,
    debugMode: true,
    networkEnabled: preferences.networkEnabled,
    inventoryAutomationEnabled: preferences.inventoryAutomationEnabled,
    statisticsEnabled: preferences.statisticsEnabled,
    aromaMapEnabled: preferences.aromaMapEnabled ?? false
  })
});
