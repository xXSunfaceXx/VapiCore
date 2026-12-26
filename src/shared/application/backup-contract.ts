import { z } from "zod";

export const backupIntervalSchema = z.enum(["disabled", "hourly", "daily", "weekly", "monthly"]);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const backupEntrySchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(255)
      .refine(
        (value) => !/[\\/]/.test(value) && [...value].every((character) => character.charCodeAt(0) >= 32)
      ),
    createdAt: z.iso.datetime(),
    sizeBytes: z.number().int().nonnegative(),
    encrypted: z.boolean(),
    revision
  })
  .strict();
export const backupStateSchema = z
  .object({
    interval: backupIntervalSchema,
    revision,
    entries: backupEntrySchema.array().max(1000),
    nextAt: z.iso.datetime().nullable(),
    automaticFailure: z.boolean()
  })
  .strict();
export const backupOperationSchema = z.object({ operationId: z.uuid() }).strict();
export const backupSettingsSchema = backupOperationSchema
  .extend({
    interval: backupIntervalSchema,
    expectedRevision: revision
  })
  .strict();
export const backupRestoreSchema = backupOperationSchema
  .extend({
    backupId: backupEntrySchema.shape.id,
    expectedRevision: revision,
    confirmed: z.literal(true)
  })
  .strict();
export const backupDeleteSchema = backupRestoreSchema;
export const backupRestartSchema = z
  .object({
    phase: z.literal("restore-pending"),
    operationId: z.uuid(),
    cleanupRequired: z.boolean()
  })
  .strict();
export const backupFaultSchema = z.enum([
  "BACKUP_CHANGED",
  "BACKUP_UNSAFE",
  "BACKUP_FAILED",
  "BACKUP_DELETE_PENDING",
  "BACKUP_ACCESS_CHANGED",
  "BACKUP_RESTORE_FAILED",
  "BACKUP_RECOVERY_REQUIRED",
  "BACKUP_PROTECTION_RECOVERY",
  "BACKUP_RESTART_REQUIRED"
]);
export type BackupState = z.infer<typeof backupStateSchema>;
export type BackupEntry = z.infer<typeof backupEntrySchema>;
export type BackupSettings = z.infer<typeof backupSettingsSchema>;
export type BackupRestore = z.infer<typeof backupRestoreSchema>;
export type BackupDelete = z.infer<typeof backupDeleteSchema>;
export type BackupRestart = z.infer<typeof backupRestartSchema>;
export type BackupFault = z.infer<typeof backupFaultSchema>;
