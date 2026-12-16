import { z } from "zod";

export const updateIntervalSchema = z.enum(["daily", "weekly", "monthly"]);
export const updateProviderSchema = z.enum(["github", "gitlab"]);
export const updateSourcePreferenceSchema = z.enum(["auto", ...updateProviderSchema.options]);

export const updateSettingsSchema = z.strictObject({
  configured: z.boolean(),
  automaticChecks: z.boolean(),
  interval: updateIntervalSchema.default("daily"),
  source: updateSourcePreferenceSchema.default("auto"),
  availableSources: z.array(updateProviderSchema).max(2).default([]),
  revision: z.string().regex(/^[a-f0-9]{64}$/)
});
export const updateSettingsChangeSchema = z.strictObject({
  automaticChecks: z.boolean(),
  interval: updateIntervalSchema.optional(),
  source: updateSourcePreferenceSchema.optional(),
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/)
});
export const updateFaultSchema = z.enum([
  "UPDATE_NOT_CONFIGURED",
  "UPDATE_BUSY",
  "UPDATE_CHANGED",
  "UPDATE_CLOSED",
  "UPDATE_FAILED",
  "UPDATE_CLEANUP_FAILED"
]);
export type UpdateSettings = z.infer<typeof updateSettingsSchema>;
