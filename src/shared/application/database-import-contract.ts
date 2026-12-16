import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../language";
import { UI_THEME_PREFERENCES } from "../ui-theme";
import { z } from "zod";
import { databaseFileNameSchema } from "./database-file-contract";
import { databaseFactorInfoSchema } from "./database-factor-contract";

export const databaseImportPickSchema = z.object({ language: z.enum(APP_BUNDLED_LANGUAGE_OPTIONS) }).strict();
export const databaseImportTokenSchema = z.object({ token: z.uuid() }).strict();
export const databaseImportPreviewSchema = z
  .object({
    token: z.uuid(),
    name: databaseFileNameSchema,
    encrypted: z.boolean(),
    bytes: z.number().int().positive(),
    factor: databaseFactorInfoSchema.optional()
  })
  .strict();
export const databaseImportCommandSchema = z
  .object({
    token: z.uuid(),
    operationId: z.uuid(),
    confirmed: z.literal(true),
    password: z.string().min(1).max(256).optional(),
    factorToken: z.uuid().optional(),
    language: z.enum(APP_BUNDLED_LANGUAGE_OPTIONS),
    theme: z.enum(UI_THEME_PREFERENCES)
  })
  .strict();
export const databaseImportFaultSchema = z.enum([
  "DB_IMPORT_UNSAFE",
  "DB_IMPORT_BUSY",
  "DB_IMPORT_CHANGED",
  "DB_IMPORT_LIMIT",
  "DB_IMPORT_FAILED"
]);
export type DatabaseImportPreview = z.infer<typeof databaseImportPreviewSchema>;
export type DatabaseImportCommand = z.infer<typeof databaseImportCommandSchema>;
export type DatabaseImportFault = z.infer<typeof databaseImportFaultSchema>;
