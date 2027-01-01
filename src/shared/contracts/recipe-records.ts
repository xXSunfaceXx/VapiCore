import { z } from "zod";
import { storageAssignmentSchema } from "../storage-location";
import { productionBatchSchema } from "../production-batch";
import { storedRecipeJsonSchema } from "./stored-recipe-payload";
import {
  binaryFlagSchema,
  nonNegativeNumberSchema,
  percentageSchema,
  positiveNumberSchema
} from "../zod-helpers";

export const recipeRowSchema = z
  .object({
    production_batches: productionBatchSchema.array().optional(),
    id: z.string().trim().min(1),
    row_revision: z.number().int().nonnegative().optional(),
    name: z.string().trim().min(1),
    target_ml: nonNegativeNumberSchema,
    target_nic_mg_ml: nonNegativeNumberSchema,
    target_pg_pct: percentageSchema,
    target_vg_pct: percentageSchema,
    nic_base_strength: nonNegativeNumberSchema,
    nic_pg_pct: percentageSchema,
    nic_vg_pct: percentageSchema,
    nic_base_carrier: z.enum(["PG", "VG", "Mixed"]),
    nic_base_density: positiveNumberSchema,
    precedence: z.enum(["PG", "VG"]),
    is_premix: binaryFlagSchema,
    allow_nic_premix: binaryFlagSchema,
    rating: z.number().finite().min(0).max(5),
    steep_days: z.number().int().min(0).nullable(),
    steep_alarm_enabled: binaryFlagSchema,
    steep_mixed_at: z.string().nullable(),
    tags_csv: z.string().nullable(),
    categories_csv: z.string().nullable(),
    notes: z.string().nullable(),
    premix_stock_ml: nonNegativeNumberSchema.nullable(),
    premix_track_inventory: binaryFlagSchema,
    premix_stock_unit: z.enum(["physical-ml", "legacy-unknown"]),
    finished_stock_ml: nonNegativeNumberSchema.nullable().optional(),
    storage_container_id: z.string().trim().min(1).max(128).nullable().optional(),
    storage_position: z.string().trim().max(6).nullable().optional(),
    package_inventory_revision: z.number().int().nonnegative().optional(),
    recipe_package_management_enabled: binaryFlagSchema.optional(),
    primary_package_count: z.number().int().nonnegative().optional(),
    finished_package_count: z.number().int().nonnegative().optional(),
    effective_storage_container_id: z.string().trim().min(1).max(128).nullable().optional(),
    effective_storage_position: z.string().trim().max(6).nullable().optional(),
    package_storage_locations: z.array(storageAssignmentSchema).optional(),
    effective_finished_storage_container_id: z.string().trim().min(1).max(128).nullable().optional(),
    effective_finished_storage_position: z.string().trim().max(6).nullable().optional(),
    payload_json: z.string().nullable(),
    updated_at: z.string().nullable()
  })
  .strict();

export function withoutProductionBatches<T extends { production_batches?: unknown }>(row: T): T {
  delete row.production_batches;
  return row;
}

export const recipeWriteRowSchema = recipeRowSchema
  .extend({
    payload_json: storedRecipeJsonSchema.nullable()
  })
  .transform(withoutProductionBatches);

export const recipeLineSchema = z
  .object({
    recipe_id: z.string().trim().min(1),
    line_no: z.number().int().positive().optional(),
    ingredient_id: z.string().trim().min(1),
    percent: percentageSchema,
    ingredient_snapshot_json: z.string().nullable().optional()
  })
  .strict();
