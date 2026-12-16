import { currencySchema } from "../zod-helpers";
import { z } from "zod";

export { currencySchema };
export const autoLockMinutesSchema = z.number().int().min(1).max(60);
export const runtimeValuesSchema = z
  .object({
    currency: currencySchema,
    trayEnabled: z.boolean(),
    trayIconTone: z.enum(["dark", "light"]),
    closeToTray: z.boolean(),
    autoLockEnabled: z.boolean().optional(),
    autoLockMinutes: autoLockMinutesSchema.optional(),
    notificationsEnabled: z.boolean(),
    toastDurationSec: z.number().min(0.5).max(60).multipleOf(0.01)
  })
  .strict();
export const runtimeStateSchema = z
  .object({
    values: runtimeValuesSchema,
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    trayAvailable: z.boolean(),
    autoLockAvailable: z.boolean().optional()
  })
  .strict();
export const runtimePatchSchema = z.discriminatedUnion("key", [
  z.object({ key: z.literal("currency"), value: currencySchema }).strict(),
  z.object({ key: z.literal("trayEnabled"), value: z.boolean() }).strict(),
  z.object({ key: z.literal("trayIconTone"), value: runtimeValuesSchema.shape.trayIconTone }).strict(),
  z.object({ key: z.literal("closeToTray"), value: z.boolean() }).strict(),
  z.object({ key: z.literal("autoLockEnabled"), value: z.boolean() }).strict(),
  z.object({ key: z.literal("autoLockMinutes"), value: autoLockMinutesSchema }).strict(),
  z.object({ key: z.literal("notificationsEnabled"), value: z.boolean() }).strict(),
  z.object({ key: z.literal("toastDurationSec"), value: runtimeValuesSchema.shape.toastDurationSec }).strict()
]);
export const runtimeChangeSchema = z
  .object({
    operationId: z.uuid(),
    expectedRevision: runtimeStateSchema.shape.revision,
    patch: runtimePatchSchema
  })
  .strict();
export const runtimeFaultSchema = z.enum(["RUNTIME_CHANGED", "TRAY_UNAVAILABLE", "AUTO_LOCK_UNAVAILABLE"]);
export type RuntimeValues = z.infer<typeof runtimeValuesSchema>;
export type RuntimeState = z.infer<typeof runtimeStateSchema>;
export type RuntimeChange = z.infer<typeof runtimeChangeSchema>;
export type RuntimePatch = z.infer<typeof runtimePatchSchema>;
export type DesktopConfiguration = Pick<
  RuntimeValues,
  "trayEnabled" | "trayIconTone" | "closeToTray" | "autoLockEnabled" | "autoLockMinutes"
> & {
  openLabel: string;
  hideLabel: string;
  lockLabel: string;
  unlockLabel: string;
  lockEnabled: boolean;
  locked: boolean;
  quitLabel: string;
};
export type DesktopPort = { sync: (configuration: DesktopConfiguration | null) => { available: boolean } };
