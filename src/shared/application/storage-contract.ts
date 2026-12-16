import { z } from "zod";
import { storageColorSchema, storageContainerRowSchema } from "../contracts/database-records";
export const storageRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const storageContainerIdSchema = z.string().trim().min(1).max(128);
export const storagePositionSchema = z
  .string()
  .trim()
  .toUpperCase()
  .max(6)
  .regex(/^[\p{L}\p{N}-]*$/u)
  .nullable();
const editableColor = z.string().toUpperCase().pipe(storageColorSchema);
export const storageEditSchema = z
  .object({
    id: storageContainerIdSchema,
    name: z.string().trim().min(1).max(24),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,3}$/),
    color: editableColor,
    text_color: editableColor.nullable().optional()
  })
  .strict();
export const storageContextSchema = z
  .object({ revision: storageRevisionSchema, containers: storageContainerRowSchema.array().max(10000) })
  .strict();
export const storageCommandSchema = z
  .object({
    operationId: z.uuid(),
    revision: storageRevisionSchema,
    change: z.discriminatedUnion("action", [
      z.object({ action: z.literal("save"), container: storageEditSchema }).strict(),
      z.object({ action: z.literal("delete"), id: storageContainerIdSchema }).strict()
    ])
  })
  .strict();
export type StorageContext = z.infer<typeof storageContextSchema>;
export type StorageCommand = z.infer<typeof storageCommandSchema>;
export type StorageEdit = z.infer<typeof storageEditSchema>;

// Version 1 remains available for exact replay of historical full-context receipts.
export const storageCommitSchema = storageCommandSchema.extend({ version: z.literal(2) });
export const storageCommittedSchema = z.strictObject({
  version: z.literal(2),
  operationId: z.uuid(),
  revision: storageRevisionSchema,
  change: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("save"), container: storageContainerRowSchema }),
    z.strictObject({ action: z.literal("delete"), id: storageContainerIdSchema })
  ])
});
export type StorageCommit = z.infer<typeof storageCommitSchema>;
export type StorageCommitted = z.infer<typeof storageCommittedSchema>;
