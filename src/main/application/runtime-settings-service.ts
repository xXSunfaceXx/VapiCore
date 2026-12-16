import { currencyOrEuro } from "../../shared/currency";
import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import {
  autoLockMinutesSchema,
  runtimeChangeSchema,
  type RuntimeValues
} from "../../shared/application/runtime-settings-contract";
import { notificationPolicy } from "../../shared/application/notification-policy";

const preferencesKey = "app_preferences_v1";
const settingsKey = "vapi-settings-v2";
const booleanPreference = (raw: unknown): boolean | null => {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(value)) return true;
  if (["0", "false", "no", "off"].includes(value)) return false;
  return null;
};
const read = (db: VapiDB) => {
  const preferences = JSON.parse(db.getAppState(preferencesKey) ?? "{}");
  const raw = preferences[settingsKey] ?? "{}";
  return { preferences, raw, settings: JSON.parse(raw) };
};
export class RuntimeSettingsError extends Error {
  constructor(readonly code: "RUNTIME_CHANGED" | "TRAY_UNAVAILABLE" | "AUTO_LOCK_UNAVAILABLE") {
    super(code);
  }
}
export function getRuntimeSettings(db: VapiDB) {
  const { preferences, settings, raw } = read(db);
  const values: RuntimeValues = {
    ...notificationPolicy(settings),
    currency: currencyOrEuro(settings.currency),
    trayEnabled: booleanPreference(preferences["vapi-tray-enabled"]) ?? settings.trayEnabled === true,
    trayIconTone: settings.trayIconTone === "light" ? "light" : "dark",
    closeToTray: booleanPreference(preferences["vapi-close-to-tray"]) ?? settings.closeToTray === true,
    autoLockEnabled: settings.autoLockEnabled === true,
    autoLockMinutes: autoLockMinutesSchema.safeParse(settings.autoLockMinutes).data ?? 5
  };
  const revision = createHash("sha256")
    .update(JSON.stringify([raw, preferences["vapi-tray-enabled"], preferences["vapi-close-to-tray"]]))
    .digest("hex");
  return { values, revision };
}
export function changeRuntimeSettings(
  db: VapiDB,
  input: unknown,
  trayAvailable: boolean,
  autoLockAvailable = false
) {
  const command = runtimeChangeSchema.parse(input);
  return db.runIdempotentMutation("flat-runtime-settings", command.operationId, command, () => {
    const current = getRuntimeSettings(db);
    if (current.revision !== command.expectedRevision) throw new RuntimeSettingsError("RUNTIME_CHANGED");
    if (
      command.patch.key === "closeToTray" &&
      command.patch.value &&
      (!current.values.trayEnabled || !trayAvailable)
    )
      throw new RuntimeSettingsError("TRAY_UNAVAILABLE");
    if (command.patch.key === "autoLockEnabled" && command.patch.value && !autoLockAvailable)
      throw new RuntimeSettingsError("AUTO_LOCK_UNAVAILABLE");
    const { preferences, settings } = read(db);
    settings[command.patch.key] = command.patch.value;
    if (command.patch.key === "trayEnabled") {
      preferences["vapi-tray-enabled"] = command.patch.value ? "1" : "0";
      if (!command.patch.value) {
        preferences["vapi-close-to-tray"] = "0";
        settings.closeToTray = false;
      }
    }
    if (command.patch.key === "closeToTray")
      preferences["vapi-close-to-tray"] = command.patch.value ? "1" : "0";
    settings.runtimeRevision = randomUUID();
    preferences[settingsKey] = JSON.stringify(settings);
    db.setAppState(preferencesKey, JSON.stringify(preferences));
    return getRuntimeSettings(db);
  });
}
