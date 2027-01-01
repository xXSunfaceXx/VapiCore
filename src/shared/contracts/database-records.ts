import { z } from "zod";
import { atfIngredientSummarySchema } from "./atf-stats";
import { storageAssignmentSchema } from "../storage-location";
import { productionBatchSchema } from "../production-batch";
import { baseIngredientKind, ingredientCarrier } from "../ingredient-composition";
import type { IngredientRow, StorageContainerRow } from "../types";
import {
  binaryFlagSchema,
  nonNegativeNumberSchema,
  percentageSchema,
  positiveNumberSchema
} from "../zod-helpers";

export const ingredientRowSchema: z.ZodType<IngredientRow> = z
  .object({
    production_batches: productionBatchSchema.array().optional(),
    id: z.string().trim().min(1),
    row_revision: z.number().int().nonnegative().optional(),
    name: z.string().trim().min(1),
    manufacturer: z.string().trim().min(1),
    kind: z.enum(["Flavor", "Nicotine", "Other", "PG", "VG"]),
    carrier: z.enum(["PG", "VG", "Mixed"]),
    pg_pct: percentageSchema,
    vg_pct: percentageSchema,
    nic_strength_mg_ml: nonNegativeNumberSchema.nullable(),
    density_g_ml: positiveNumberSchema,
    user_single_pct: percentageSchema.nullable(),
    user_recommended_pct: percentageSchema.nullable(),
    user_max_pct: percentageSchema.nullable(),
    steep_days: z.number().int().min(0).nullable(),
    steep_days_max: z.number().int().min(0).nullable().default(null),
    vendor: z.string().nullable(),
    purchase_date: z.string().nullable(),
    purchase_cost: nonNegativeNumberSchema.nullable(),
    purchase_volume_ml: nonNegativeNumberSchema.nullable(),
    cost_per_ml: nonNegativeNumberSchema.nullable(),
    stock_ml: nonNegativeNumberSchema.nullable().transform((value) => value ?? 0),
    low_stock_threshold_ml: nonNegativeNumberSchema.nullable(),
    storage_container_id: z.string().trim().min(1).max(128).nullable().optional().default(null),
    storage_position: z.string().trim().max(6).nullable().optional().default(null),
    url: z.string().nullable(),
    shop_url: z.string().trim().max(2000).nullable().default(null),
    notes: z.string().nullable(),
    rating: z.number().finite().min(0).max(5),
    is_active: binaryFlagSchema,
    is_stashed: binaryFlagSchema,
    category: z.string().nullable(),
    categories_csv: z.string().nullable(),
    tags_csv: z.string().max(4000).nullable().optional(),
    atf_stats_json: z.string().nullable(),
    atf_stats_updated_at: z.string().nullable(),
    atf_summary: atfIngredientSummarySchema.optional(),
    package_inventory_revision: z.number().int().nonnegative().optional().default(0),
    package_management_enabled: binaryFlagSchema.optional().default(0),
    package_count: z.number().int().nonnegative().optional().default(0),
    effective_storage_container_id: z.string().trim().min(1).max(128).nullable().optional().default(null),
    effective_storage_position: z.string().trim().max(6).nullable().optional().default(null),
    package_storage_locations: z.array(storageAssignmentSchema).optional()
  })
  .strict()
  .superRefine((row, context) => {
    if (row.steep_days_max === null) return;
    if (row.steep_days === null || row.steep_days_max <= row.steep_days) {
      context.addIssue({
        code: "custom",
        path: ["steep_days_max"],
        message: "steep_days_max must be greater than steep_days"
      });
    }
  });

export const ingredientWriteRowSchema = ingredientRowSchema
  .superRefine((row, context) => {
    const issue = (field: keyof IngredientRow, message: string) =>
      context.addIssue({ code: "custom", path: [field], message });
    if (Math.abs(row.pg_pct + row.vg_pct - 100) > 0.001)
      issue("pg_pct", "PG and VG must add up to 100 percent.");
    if (
      (row.kind === "PG" || row.kind === "VG") &&
      baseIngredientKind(row.pg_pct, row.vg_pct, 0) !== row.kind
    ) {
      issue(
        row.kind === "PG" ? "pg_pct" : "vg_pct",
        `${row.kind} ingredients must contain 100 percent ${row.kind}.`
      );
    }
    if (row.carrier !== ingredientCarrier(row.pg_pct, row.vg_pct))
      issue("carrier", "Carrier must match the PG/VG composition.");
    if (row.kind !== "Nicotine" && Number(row.nic_strength_mg_ml) > 0)
      issue("nic_strength_mg_ml", "Only nicotine ingredients may specify nicotine strength.");
    if (row.kind !== "Flavor") {
      for (const field of [
        "user_single_pct",
        "user_recommended_pct",
        "user_max_pct",
        "steep_days",
        "steep_days_max"
      ] as const) {
        if (row[field] !== null) issue(field, "Usage and steeping values belong to flavor ingredients only.");
      }
    }
  })
  .transform((row) => {
    const write = { ...row };
    delete write.atf_summary;
    delete write.production_batches;
    return write;
  });

export const storageColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-F]{6}$/);

export const storageContainerRowSchema: z.ZodType<StorageContainerRow> = z
  .object({
    id: z.string().trim().min(1).max(128),
    name: z.string().trim().min(1).max(24),
    code: z
      .string()
      .trim()
      .regex(/^[A-Z0-9]{1,3}$/),
    color: storageColorSchema,
    text_color: storageColorSchema.nullable().optional(),
    ingredient_count: z.number().int().nonnegative(),
    shopping_count: z.number().int().nonnegative(),
    recipe_count: z.number().int().nonnegative().optional().default(0),
    liquid_count: z.number().int().nonnegative().optional().default(0),
    created_at: z.string().trim().min(1),
    updated_at: z.string().trim().min(1)
  })
  .strict();
