import { z } from "zod";
import { batchCodeSchema } from "../production-batch";
import {
  storageContextSchema,
  storageRevisionSchema,
  storageContainerIdSchema,
  storagePositionSchema
} from "./storage-contract";
export const packageOwnerSchema = z
  .object({ group: z.enum(["ingredients", "premixes", "liquids"]), id: z.string().trim().min(1).max(260) })
  .strict();
export const packageSelectionSchema = z
  .object({
    group: packageOwnerSchema.shape.group,
    ids: z
      .array(packageOwnerSchema.shape.id)
      .min(1)
      .max(5000)
      .refine((ids) => new Set(ids).size === ids.length)
  })
  .strict();
export const packageEntrySchema = z
  .object({
    id: z.string().trim().min(1).max(260),
    label: z.string().trim().max(24),
    capacity_ml: z.number().finite().min(0.000001).max(1_000_000),
    remaining_ml: z.number().finite().nonnegative().max(1_000_000),
    storage_container_id: storageContainerIdSchema.nullable(),
    storage_position: storagePositionSchema
  })
  .strict()
  .refine((entry) => entry.remaining_ml <= entry.capacity_ml)
  .refine((entry) => Boolean(entry.storage_container_id) || !entry.storage_position);
export const packageContextSchema = z
  .object({
    batchCodes: z.record(z.string(), batchCodeSchema).optional(),
    owner: packageOwnerSchema.extend({
      name: z.string(),
      manufacturer: z.string(),
      defaultContainerId: storageContainerIdSchema.optional(),
      defaultPosition: storagePositionSchema.optional(),
      stockMl: z.number().finite().nonnegative()
    }),
    enabled: z.boolean(),
    revision: storageRevisionSchema,
    storage: storageContextSchema,
    packages: packageEntrySchema
      .array()
      .max(10000)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length)
  })
  .strict();
const packageEditSchema = z.object({ action: z.enum(["add", "update"]), entry: packageEntrySchema }).strict();
export const packageChangeSchema = z.discriminatedUnion("action", [
  packageEditSchema,
  z.object({ action: z.literal("delete"), id: packageEntrySchema.shape.id }).strict(),
  z
    .object({
      action: z.literal("reorder"),
      ids: z
        .array(packageEntrySchema.shape.id)
        .min(1)
        .max(10000)
        .refine((ids) => new Set(ids).size === ids.length)
    })
    .strict()
]);
export const packageCommandSchema = z
  .object({
    operationId: z.uuid(),
    owner: packageOwnerSchema,
    revision: storageRevisionSchema,
    change: packageChangeSchema
  })
  .strict()
  .refine(
    (command) =>
      command.owner.group === "liquids" ||
      (command.change.action === "reorder"
        ? command.change.ids.every((id) => id.length <= 128)
        : !("entry" in command.change) || command.change.entry.id.length <= 128)
  );
export const packageBatchCommandSchema = z
  .object({
    operationId: z.uuid(),
    group: packageOwnerSchema.shape.group,
    owners: z
      .array(
        z
          .object({
            id: packageOwnerSchema.shape.id,
            revision: storageRevisionSchema,
            changes: packageEditSchema.array().min(1).max(10000)
          })
          .strict()
      )
      .min(1)
      .max(5000)
  })
  .strict()
  .refine(({ owners }) => new Set(owners.map((owner) => owner.id)).size === owners.length)
  .refine(({ owners, group }) => {
    const ids = new Set<string>();
    for (const owner of owners) {
      for (const { entry } of owner.changes) {
        if (ids.size >= 10000 || ids.has(entry.id) || (group !== "liquids" && entry.id.length > 128))
          return false;
        ids.add(entry.id);
      }
    }
    return true;
  });
export const packageBatchResultSchema = z.object({ saved: z.number().int().min(1).max(5000) }).strict();
export type PackageBatchCommand = z.infer<typeof packageBatchCommandSchema>;
export type PackageOwner = z.infer<typeof packageOwnerSchema>;
export type PackageSelection = z.infer<typeof packageSelectionSchema>;
export type PackageEntry = z.infer<typeof packageEntrySchema>;
export type PackageContext = z.infer<typeof packageContextSchema>;
export type PackageCommand = z.infer<typeof packageCommandSchema>;
