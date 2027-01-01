import { z } from "zod";
import { nonNegativeNumberSchema, percentageSchema, positiveNumberSchema } from "./zod-helpers";

export const batchCodeSchema = z.string().regex(/^[BLP]-\d{6}-\d{2,16}$/);

// Read-only production history. A recipe edit must never turn into a batch.
export const productionBatchSchema = z
  .object({
    code: batchCodeSchema,
    mixed_at: z.string().datetime({ offset: true }),
    produced_ml: positiveNumberSchema,
    package_id: z.string().min(1).optional(),
    pg_pct: percentageSchema.optional(),
    vg_pct: percentageSchema.optional(),
    nic_strength_mg_ml: nonNegativeNumberSchema.optional(),
    premix_percent: percentageSchema.optional(),
    flavours: z
      .array(
        z
          .object({
            name: z.string(),
            manufacturer: z.string(),
            percent: percentageSchema
          })
          .strict()
      )
      .max(10_000)
      .optional()
  })
  .strict();

export type ProductionBatch = z.infer<typeof productionBatchSchema>;
