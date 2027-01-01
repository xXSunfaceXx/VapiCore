import { currencySchema } from "./zod-helpers";
import { z } from "zod";
import { storageAssignmentSchema } from "./storage-location";
import { productionBatchSchema } from "./production-batch";

const amountSchema = z.number().finite().min(0).max(1_000_000_000);
const optionalDateSchema = z.string().datetime({ offset: true }).nullable();
const storageSchema = {
  storage_container_id: z.string().trim().min(1).max(128).nullable(),
  storage_position: z
    .string()
    .trim()
    .max(6)
    .regex(/^[\p{L}\p{N}-]*$/u)
    .nullable()
};

export const liquidRowSchema = z.object({
  production_batches: productionBatchSchema.array().optional(),
  id: z.string().min(1),
  source_recipe_id: z.string().nullable(),
  source_kind: z.enum(["recipe", "premix"]),
  name: z.string().trim().min(1).max(200),
  stock_ml: amountSchema,
  produced_ml: amountSchema,
  mixed_at: optionalDateSchema,
  steep_started_at: optionalDateSchema,
  steep_days: z.number().int().min(0).max(3650),
  nic_mg_ml: z.number().finite().nonnegative().nullable(),
  pg_pct: z.number().finite().min(0).max(100).nullable(),
  vg_pct: z.number().finite().min(0).max(100).nullable(),
  snapshot_json: z.string(),
  snapshot_known: z.union([z.literal(0), z.literal(1)]),
  notes: z.string().max(20_000),
  ...storageSchema,
  row_revision: z.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
  package_count: z.number().int().nonnegative().default(0),
  package_storage_locations: z.array(storageAssignmentSchema).optional()
});
export type LiquidRow = z.infer<typeof liquidRowSchema>;
export const liquidProductionCostSchema = z
  .object({
    totalMicros: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    currency: currencySchema,
    complete: z.boolean(),
    knownRows: z.number().int().nonnegative()
  })
  .strict();
export const liquidSummarySchema = liquidRowSchema.omit({ snapshot_json: true }).extend({
  production_cost: liquidProductionCostSchema.nullable().optional(),
  aroma_names: z.array(z.string()).default([]),
  categories_csv: z.string().nullable().default(null)
});
export type LiquidSummary = z.infer<typeof liquidSummarySchema>;

export const liquidCompositionSchema = z.object({
  components: z
    .array(z.object({ name: z.string(), manufacturer: z.string(), amountMl: amountSchema, kind: z.string() }))
    .default([]),
  formula: z
    .array(z.object({ name: z.string(), manufacturer: z.string(), percent: z.number().nonnegative() }))
    .default([])
});
export const readLiquidComposition = (snapshot: string) => {
  try {
    const parsed = liquidCompositionSchema.safeParse(JSON.parse(snapshot));
    return parsed.success ? parsed.data : { components: [], formula: [] };
  } catch {
    return { components: [], formula: [] };
  }
};

export const liquidPackageInputSchema = z
  .object({
    id: z.string().trim().min(1).max(260),
    label: z.string().trim().max(24),
    capacity_ml: z.number().finite().positive().max(1_000_000),
    remaining_ml: z.number().finite().nonnegative().max(1_000_000),
    ...storageSchema
  })
  .strict();
export type LiquidPackageInput = z.infer<typeof liquidPackageInputSchema>;
export const liquidPackageRowSchema = liquidPackageInputSchema.extend({
  liquid_id: z.string().min(1),
  created_at: z.string(),
  updated_at: z.string()
});
export type LiquidPackageRow = z.infer<typeof liquidPackageRowSchema>;

export const liquidSnapshotSchema = z.object({
  liquid: liquidRowSchema,
  packages: z.array(liquidPackageRowSchema),
  package_management_enabled: z.boolean()
});
export type LiquidSnapshot = z.infer<typeof liquidSnapshotSchema>;
export const liquidEditSchema = z
  .object({
    id: z.string().min(1),
    expectedRevision: z.number().int().nonnegative(),
    patch: z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        stock_ml: amountSchema.optional(),
        notes: z.string().max(20_000).optional(),
        steep_days: z.number().int().min(0).max(3650).optional(),
        steep_started_at: optionalDateSchema.optional(),
        storage_container_id: storageSchema.storage_container_id.optional(),
        storage_position: storageSchema.storage_position.optional()
      })
      .strict()
  })
  .strict();
export type LiquidEdit = z.infer<typeof liquidEditSchema>;
export const liquidPackagesReplaceSchema = z
  .object({
    id: z.string().min(1),
    expectedRevision: z.number().int().nonnegative(),
    packages: z.array(liquidPackageInputSchema).max(10_000)
  })
  .strict();
