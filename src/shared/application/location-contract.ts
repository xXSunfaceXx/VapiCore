import { z } from "zod";
import { startupThemeSchema } from "./startup-theme-contract";
export const locationSourceSchema = z.enum([
  "default",
  "selected",
  "argument",
  "environment",
  "portable-package",
  "portable-flag",
  "portable-marker"
]);
export const profileLocationSchema = z
  .object({
    directory: z.string().min(1).max(32768),
    profileDirectory: z.string().min(1).max(32768),
    source: locationSourceSchema,
    portable: z.boolean()
  })
  .strict();
export const locationFaultSchema = z.enum([
  "LOCATION_INVALID",
  "LOCATION_UNSAFE",
  "LOCATION_UNAVAILABLE",
  "LOCATION_WRITE_FAILED",
  "LOCATION_CHANGED",
  "LOCATION_RESTART_REQUIRED",
  "LOCATION_DATABASE_PROFILE"
]);
export const locationPickSchema = z
  .object({ language: z.string().min(2).max(35), kind: z.enum(["directory", "database"]).optional() })
  .strict();
export const locationCopySchema = z.object({ field: z.enum(["directory", "profileDirectory"]) }).strict();
export const locationTokenSchema = z.object({ token: z.uuid() }).strict();
export const locationPreviewSchema = z
  .object({
    token: z.uuid(),
    directory: z.string().min(1).max(32768),
    existing: z.boolean(),
    databaseName: z.string().min(1).max(120).optional()
  })
  .strict();
export const locationCommitSchema = locationTokenSchema
  .extend({ operationId: z.uuid(), confirmed: z.literal(true), setupTheme: startupThemeSchema.optional() })
  .strict();
export const locationRestartSchema = z
  .object({ phase: z.literal("location-switch-pending"), operationId: z.uuid() })
  .strict();
export type LocationPreview = z.infer<typeof locationPreviewSchema>;
export type LocationCommit = z.infer<typeof locationCommitSchema>;
export type ProfileLocation = z.infer<typeof profileLocationSchema>;
export type LocationFault = z.infer<typeof locationFaultSchema>;

export const canChooseProfile = (location: ProfileLocation) =>
  location.portable || location.source === "default" || location.source === "selected";
