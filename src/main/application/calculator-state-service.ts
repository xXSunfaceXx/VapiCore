import { workspacePageSchema, type WorkspacePage } from "../../shared/application/workspace-window-contract";
import type { VapiDB } from "../db";
import { decodeStoredCalculatorDraft } from "./calculator-draft-storage";
import {
  calculatorDefaultsSchema,
  calculatorDraftRecordSchema,
  defaultCalculatorDefaults,
  type CalculatorDraftRecord,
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

// One bounded entry per workspace in the unlocked profile. Retain the validation
// and queue used at window handoff, without writing the draft into SQLite.
export function createCalculatorDraftSession() {
  const snapshots = new Map<string, { current?: CalculatorDraftRecord }>();
  return {
    clear: () => snapshots.clear(),
    release: (page?: WorkspacePage | null) => snapshots.delete(draftKey(page)),
    read(database: VapiDB, page?: WorkspacePage | null) {
      const key = draftKey(page);
      const current = snapshots.get(key)?.current;
      if (current) return currentDraftCategories(database, current);
      // Older versions stored a snapshot here. Reads never migrate or erase it.
      const saved = database.getAppState(key);
      return saved ? currentDraftCategories(database, decodeStoredCalculatorDraft(JSON.parse(saved))) : null;
    },
    // Capture the current window before enqueueing. A late write after a reload
    // can then only reach the old, detached slot.
    prepare(input: unknown, page?: WorkspacePage | null) {
      const key = draftKey(page);
      const slot = snapshots.get(key) ?? {};
      snapshots.set(key, slot);
      return (database: VapiDB) => {
        const draft = currentDraftCategories(database, input);
        slot.current = draft;
        return structuredClone(draft);
      };
    }
  };
}
const currentDraftCategories = (database: VapiDB, input: unknown) => {
  const draft = calculatorDraftRecordSchema.parse(input);
  const available = new Set(database.getCategoryCatalog().entries.map((row) => row.id));
  return {
    ...draft,
    draft: { ...draft.draft, categories: draft.draft.categories.filter((id) => available.has(id)) }
  };
};
