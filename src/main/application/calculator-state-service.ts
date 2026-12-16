import { workspacePageSchema, type WorkspacePage } from "../../shared/application/workspace-window-contract";
import type { VapiDB } from "../db";
import { decodeStoredCalculatorDraft } from "./calculator-draft-storage";
import {
  calculatorDefaultsSchema,
  calculatorDraftRecordSchema,
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../shared/application/calculator-state-contract";

export const CALCULATOR_DRAFT_KEY = "flat_calculator_draft_v1";
const preferencesKey = "app_preferences_v1";
const settingsKey = "vapi-settings-v2";
const readSettings = (database: VapiDB) => {
  const preferences = JSON.parse(database.getAppState(preferencesKey) ?? "{}");
  const settings = JSON.parse(preferences[settingsKey] ?? "{}");
  return { preferences, settings };
};

export const readCalculatorDefaults = (database: VapiDB): CalculatorDefaults => {
  const { settings } = readSettings(database);
  const keys = Object.keys(defaultCalculatorDefaults());
  return calculatorDefaultsSchema.parse(
    Object.fromEntries(keys.filter((key) => settings[key] !== undefined).map((key) => [key, settings[key]]))
  );
};

export const writeCalculatorDefaults = (database: VapiDB, input: unknown): CalculatorDefaults => {
  const defaults = calculatorDefaultsSchema.parse(input);
  const { preferences, settings } = readSettings(database);
  database.setAppState(
    preferencesKey,
    JSON.stringify({
      ...preferences,
      [settingsKey]: JSON.stringify({ ...settings, ...defaults })
    })
  );
  return defaults;
};

const draftKey = (page?: WorkspacePage | null) =>
  page ? `${CALCULATOR_DRAFT_KEY}:${workspacePageSchema.parse(page)}` : CALCULATOR_DRAFT_KEY;
export const readCalculatorDraft = (database: VapiDB, page?: WorkspacePage | null) => {
  const saved = database.getAppState(draftKey(page));
  return saved ? currentDraftCategories(database, decodeStoredCalculatorDraft(JSON.parse(saved))) : null;
};

export const writeCalculatorDraft = (database: VapiDB, input: unknown, page?: WorkspacePage | null) => {
  const draft = currentDraftCategories(database, input);
  database.setAppState(draftKey(page), JSON.stringify(draft));
  return draft;
};

const currentDraftCategories = (database: VapiDB, input: unknown) => {
  const draft = calculatorDraftRecordSchema.parse(input);
  const available = new Set(database.getCategoryCatalog().entries.map((row) => row.id));
  return {
    ...draft,
    draft: { ...draft.draft, categories: draft.draft.categories.filter((id) => available.has(id)) }
  };
};
