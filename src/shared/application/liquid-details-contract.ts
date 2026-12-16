import { z } from "zod";
import { liquidEditSchema } from "../liquid-inventory";

export const liquidDetailsCommandSchema = liquidEditSchema
  .extend({
    id: z.string().trim().min(1).max(260),
    operationId: z.uuid(),
    expectedPackageManagement: z.boolean()
  })
  .strict()
  .refine((value) => Object.keys(value.patch).length > 0)
  .refine(
    (value) =>
      !value.expectedPackageManagement ||
      !["stock_ml", "storage_container_id", "storage_position"].some((key) => key in value.patch)
  )
  .refine((value) => !value.patch.storage_position || value.patch.storage_container_id !== null);
export type LiquidDetailsCommand = z.infer<typeof liquidDetailsCommandSchema>;
