import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import { encodeUserError } from "../../shared/user-error";
import { featureChangeSchema, featureStateSchema } from "../../shared/application/features-contract";

const preferencesKey = "app_preferences_v1";
const settingsKey = "vapi-settings-v2";
const readSettings = (db: VapiDB) => {
  const preferences = JSON.parse(db.getAppState(preferencesKey) ?? "{}");
  const raw = preferences[settingsKey] ?? "{}";
  return { preferences, raw, settings: JSON.parse(raw) };
};
export function getFeatureState(db: VapiDB) {
  const { raw, settings } = readSettings(db);
  const values = {
    inventoryAutomationEnabled: settings.inventoryAutomationEnabled === true,
    packageManagementEnabled: db.getPackageManagementStatus().enabled,
    recipePackageManagementEnabled: db.getRecipePackageManagementStatus().enabled,
    statisticsEnabled: settings.statisticsEnabled === true,
    aromaMapEnabled: settings.aromaMapEnabled === true
  };
  const ordered = (entries: Array<readonly [string, ...number[]]>) =>
    entries.sort(([left], [right]) => left.localeCompare(right));
  const revision = createHash("sha256")
    .update(
      JSON.stringify({
        raw,
        values,
        ...Object.fromEntries(
          Object.entries(db.featureRevisions()).map(([key, rows]) => [key, ordered(rows)])
        )
      })
    )
    .digest("hex");
  return featureStateSchema.parse({ values, revision });
}
export function changeFeature(db: VapiDB, input: unknown) {
  const command = featureChangeSchema.parse(input);
  return db.runIdempotentMutation("flat-feature-change", command.operationId, command, () => {
    const before = getFeatureState(db);
    if (before.revision !== command.expectedRevision)
      throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
    if (before.values[command.key] === command.enabled) return before;
    const { preferences, settings } = readSettings(db);
    if (command.key === "packageManagementEnabled") db.setPackageManagementEnabled(command.enabled);
    else if (command.key === "recipePackageManagementEnabled")
      db.setRecipePackageManagementEnabled(command.enabled);
    else settings[command.key] = command.enabled;
    settings.featureRevision = randomUUID();
    preferences[settingsKey] = JSON.stringify(settings);
    db.setAppState(preferencesKey, JSON.stringify(preferences));
    return getFeatureState(db);
  });
}
