import { z } from "zod";
import { storageContainerRowSchema } from "../contracts/database-records";
const amount = z.number().finite().positive().max(1_000_000);
export const productionPackageSchema = z
  .object({
    mode: z.literal("new"),
    inventory_kind: z.enum(["primary", "finished"]),
    package_id: z.string().trim().min(1).max(128),
    amount_ml: amount,
    expected_remaining_ml: z.null(),
    label: z.string().trim().max(24),
    capacity_ml: amount,
    storage_container_id: z.string().trim().min(1).max(128).nullable(),
    storage_position: z
      .string()
      .trim()
      .max(6)
      .regex(/^[\p{L}\p{N}-]*$/u)
      .nullable()
  })
  .strict()
  .refine((target) => !target.storage_position || !!target.storage_container_id)
  .refine((target) => target.capacity_ml >= target.amount_ml);

export const outputPackageSchema = productionPackageSchema.safeExtend({
  inventory_kind: z.literal("finished")
});
export const outputPackageRequestSchema = z
  .object({ recipeId: z.string().trim().min(1).max(260), inventoryKind: z.enum(["primary", "finished"]) })
  .strict();
export const outputPackageContextSchema = z
  .object({
    enabled: z.boolean(),
    inventoryKind: z.enum(["primary", "finished"]),
    containers: storageContainerRowSchema.array().max(10000)
  })
  .strict();
export type ProductionPackage = z.infer<typeof productionPackageSchema>;
export type OutputPackageContext = z.infer<typeof outputPackageContextSchema>;
