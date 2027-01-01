import { z } from "zod";
import { getLabelTemplates, changeLabelTemplate } from "./label-template-service";
import { DEFAULT_UI_THEME, type UiThemePreference } from "../../shared/ui-theme";
import { TOTP_SETUP_PENDING_KEY } from "../../shared/totp-contract";
import {
  defaultWorkspacePreferences,
  workspacePreferencesSchema,
  readWorkspacePreferences
} from "../../shared/application/workspace-contract";
import { parseInput, type ProfileCommandContext } from "./profile-command-context";
import { currencyOrEuro } from "../../shared/currency";
import { mergePreferenceChanges } from "../../shared/application/preference-patch";
import { createTranslationService, TranslationError, type TranslationPorts } from "./translation-service";
import type { TranslationScope } from "../../shared/application/translation-catalog";
import { readScalePreferences, writeScalePreferences } from "../../shared/application/scale-contract";

export const PROFILE_PREFERENCES_KEY = "app_preferences_v1";

type PreferenceContext = ProfileCommandContext & {
  options: {
    saveStartupTheme?: (theme: UiThemePreference) => Promise<void>;
    translationPorts?: TranslationPorts;
  };
  directory: string;
  hasDatabase: () => boolean;
  onStartupThemeFailure: () => void;
};

export function createProfilePreferences({
  run,
  requireDatabase,
  directory,
  options,
  hasDatabase,
  onStartupThemeFailure
}: PreferenceContext) {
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
  const rememberStartupTheme = async () => {
    if (!hasDatabase() || !options.saveStartupTheme) return;
    try {
      await options.saveStartupTheme(workspacePreferences().theme);
    } catch {
      // A cosmetic cache failure must not turn a committed database action into an uncertain failure.
      onStartupThemeFailure();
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

  const inventoryAutomationEnabled = () => {
    const settings = JSON.parse(readPreferences()["vapi-settings-v2"] ?? "{}");
    return settings.inventoryAutomationEnabled === true;
  };

  const preferredCurrency = () => {
    const currency = JSON.parse(readPreferences()["vapi-settings-v2"] ?? "{}").currency;
    return currencyOrEuro(currency);
  };

  const commands = {
    getLabelTemplates: () => run(() => getLabelTemplates(requireDatabase())),
    changeLabelTemplate: (input: unknown) => run(() => changeLabelTemplate(requireDatabase(), input)),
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
      })
  };
  return {
    commands,
    translations,
    readPreferences,
    workspacePreferences,
    clearTotpSetupPending,
    rememberStartupTheme,
    inventoryAutomationEnabled,
    preferredCurrency
  };
}
