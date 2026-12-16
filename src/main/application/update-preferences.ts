import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { VapiDB } from "../db";
import { UpdateServiceError } from "./update-service";
import {
  updateIntervalSchema,
  updateSourcePreferenceSchema,
  type updateSettingsChangeSchema
} from "../../shared/application/update-settings-contract";

export const UPDATE_PREFERENCES_KEY = "updates_preferences_v1";
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60_000;
const intervals = {
  daily: UPDATE_CHECK_INTERVAL_MS,
  weekly: 7 * UPDATE_CHECK_INTERVAL_MS,
  monthly: 30 * UPDATE_CHECK_INTERVAL_MS
};
const storedSchema = z.strictObject({
  version: z.literal(1),
  automaticChecks: z.boolean(),
  interval: updateIntervalSchema.default("daily"),
  source: z.string().max(64).pipe(updateSourcePreferenceSchema.catch("auto")).default("auto"),
  changeId: z.uuid().nullable(),
  lastAttemptAt: z.iso.datetime().nullable()
});
const read = (db: VapiDB) => {
  const raw = db.getAppState(UPDATE_PREFERENCES_KEY);
  if (raw && raw.length > 4096) throw new UpdateServiceError("UPDATE_CHANGED");
  return raw
    ? storedSchema.parse(JSON.parse(raw))
    : {
        version: 1 as const,
        automaticChecks: false,
        interval: "daily" as const,
        source: "auto" as const,
        changeId: null,
        lastAttemptAt: null
      };
};
export const readUpdatePreferences = (db: VapiDB) => {
  const value = read(db);
  return {
    ...value,
    revision: createHash("sha256")
      .update(JSON.stringify([value.automaticChecks, value.interval, value.source, value.changeId]))
      .digest("hex")
  };
};
export function changeUpdatePreferences(db: VapiDB, command: z.infer<typeof updateSettingsChangeSchema>) {
  if (readUpdatePreferences(db).revision !== command.expectedRevision)
    throw new UpdateServiceError("UPDATE_CHANGED");
  db.setAppState(
    UPDATE_PREFERENCES_KEY,
    JSON.stringify({
      ...read(db),
      automaticChecks: command.automaticChecks,
      ...(command.interval ? { interval: command.interval } : {}),
      ...(command.source ? { source: command.source } : {}),
      changeId: randomUUID()
    })
  );
}
export const recordUpdateAttempt = (db: VapiDB) =>
  db.setAppState(
    UPDATE_PREFERENCES_KEY,
    JSON.stringify({ ...read(db), lastAttemptAt: new Date().toISOString() })
  );
export const automaticUpdateDue = (db: VapiDB) => {
  const value = read(db);
  return (
    value.automaticChecks &&
    (value.lastAttemptAt === null ||
      Date.now() - Date.parse(value.lastAttemptAt) >= intervals[value.interval])
  );
};
