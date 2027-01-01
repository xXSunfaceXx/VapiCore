import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../language";
import { UI_THEME_PREFERENCES } from "../ui-theme";
import { databaseFileNameSchema } from "./database-file-contract";
import { locationRestartSchema } from "./location-contract";
import { backupRestartSchema } from "./backup-contract";
import { scalePreferencesSchema } from "./scale-contract";
import { z } from "zod";
import { databaseFactorInfoSchema } from "./database-factor-contract";
import { DB_PASSWORD_MIN_LENGTH } from "../constants";
import { totpCodeSchema, totpStatusSchema } from "../totp-contract";

export const profileSetupSchema = z
  .object({
    databaseFileName: databaseFileNameSchema.optional(),
    language: z.enum(APP_BUNDLED_LANGUAGE_OPTIONS),
    theme: z.enum(UI_THEME_PREFERENCES),
    protection: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("plain") }).strict(),
      z
        .object({ mode: z.literal("encrypted"), password: z.string().min(DB_PASSWORD_MIN_LENGTH).max(256) })
        .strict()
    ]),
    networkEnabled: z.boolean(),
    inventoryAutomationEnabled: z.boolean(),
    packageManagementEnabled: z.boolean(),
    recipePackageManagementEnabled: z.boolean(),
    statisticsEnabled: z.boolean(),
    aromaMapEnabled: z.boolean().optional(),
    totpSetupAfterSetup: z.boolean(),
    totpEnrollmentId: z.uuid().optional(),
    uiScale: scalePreferencesSchema.optional()
  })
  .strict()
  .refine(
    (value) =>
      !(value.totpSetupAfterSetup || value.totpEnrollmentId) || value.protection.mode === "encrypted",
    {
      path: ["totpSetupAfterSetup"],
      message: "TOTP requires database encryption."
    }
  )
  .refine((value) => !value.totpEnrollmentId || !value.totpSetupAfterSetup, {
    path: ["totpEnrollmentId"],
    message: "Choose one TOTP setup flow."
  });

export const profileUnlockSchema = z
  .object({
    password: z.string().min(1).max(256),
    code: totpCodeSchema.optional(),
    factorToken: z.uuid().optional()
  })
  .strict();

export const newPasswordSchema = z
  .object({ password: z.string().min(DB_PASSWORD_MIN_LENGTH).max(256) })
  .strict();
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(DB_PASSWORD_MIN_LENGTH).max(256)
  })
  .strict();

export const profileStatusSchema = z.discriminatedUnion("phase", [
  backupRestartSchema,
  locationRestartSchema,
  z.strictObject({
    phase: z.literal("update-required"),
    version: z.string().min(1).max(80),
    flatpak: z.boolean()
  }),
  z
    .object({
      phase: z.literal("setup-required"),
      recovery: z.enum(["missing-database", "missing-directory", "older-schema"]).optional()
    })
    .strict(),
  z
    .object({
      phase: z.literal("locked"),
      nextStep: z.enum(["password", "totp"]),
      factor: databaseFactorInfoSchema.optional()
    })
    .strict(),
  z
    .object({
      phase: z.literal("ready"),
      encrypted: z.boolean(),
      totp: totpStatusSchema,
      totpSetupPending: z.boolean(),
      factor: databaseFactorInfoSchema.optional(),
      backupProtectionWarning: z.enum(["enable", "change", "disable"]).optional()
    })
    .strict()
]);

export const profileFaultSchema = z.enum([
  "INVALID_INPUT",
  "PROFILE_ALREADY_EXISTS",
  "PROFILE_INCOMPLETE",
  "PROFILE_UNSAFE_PATH",
  "PROFILE_NOT_READY",
  "PROFILE_NOT_ENCRYPTED",
  "PROFILE_CLOSED",
  "PROFILE_OPERATION_FAILED",
  "LABEL_PRINTER_UNAVAILABLE",
  "LABEL_PRINT_FORMAT",
  "LABEL_PRINT_FAILED",
  "WORKSPACE_BUSY"
]);

export type ProfileSetup = z.infer<typeof profileSetupSchema>;
export type ProfileStatus = z.infer<typeof profileStatusSchema>;
export type ProfileFault = z.infer<typeof profileFaultSchema>;
