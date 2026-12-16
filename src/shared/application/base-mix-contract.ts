import { currencySchema } from "../zod-helpers";
import { z } from "zod";
import { ingredientRowSchema } from "../contracts/database-records";
import { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "../constants";
import { PURE_NICOTINE_DENSITY_G_ML } from "../domain/mixing/ingredient-density";
import { categoryCatalogSchema, categoryRecordSchema } from "../category-schemas";

export const BASE_MIX_TYPES = ["Nicotine", "VPG", "PG", "VG"] as const;
export const MAX_BASE_MIX_ROWS = 12;
const amount = z.number().finite().min(0).max(1_000_000);
const strength = z.number().finite().min(0).max(1000);
const percentage = z.number().finite().min(0).max(100);
export const baseMixRowSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(["", ...BASE_MIX_TYPES]),
    ingredientId: z.string().trim().max(260).nullable(),
    nicotine: strength,
    pg: percentage,
    vg: percentage,
    amountMl: amount
  })
  .strict();
export const baseMixSpecSchema = z
  .object({
    fromStock: z.boolean(),
    targetEnabled: z.boolean(),
    target: z
      .object({ totalMl: amount, nicotineMgMl: strength, pgPct: percentage, vgPct: percentage })
      .strict(),
    rows: baseMixRowSchema.array().min(1).max(MAX_BASE_MIX_ROWS)
  })
  .strict()
  .refine((value) => new Set(value.rows.map((row) => row.id)).size === value.rows.length);
export const baseMixContextSchema = z
  .object({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    categories: categoryCatalogSchema,
    ingredients: ingredientRowSchema.array(),
    densities: z
      .object({
        pg: z.number().finite().min(0.2).max(3),
        vg: z.number().finite().min(0.2).max(3),
        nicotinePure: z.number().finite().min(0.2).max(3).default(PURE_NICOTINE_DENSITY_G_ML)
      })
      .strict()
      .default({
        pg: PG_DENSITY_G_PER_ML,
        vg: VG_DENSITY_G_PER_ML,
        nicotinePure: PURE_NICOTINE_DENSITY_G_ML
      }),
    inventoryAutomationEnabled: z.boolean(),
    packageManagementEnabled: z.boolean(),
    currency: currencySchema
  })
  .strict();
export const baseMixCommandSchema = z
  .object({
    operationId: z.uuid(),
    revision: baseMixContextSchema.shape.revision,
    name: z.string().trim().min(1).max(250),
    manufacturer: z.string().trim().min(1).max(250),
    tags: z.string().trim().max(4000).optional(),
    categories: categoryRecordSchema.shape.id
      .array()
      .max(512)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
    spec: baseMixSpecSchema
  })
  .strict();
export const baseMixResultSchema = z
  .object({
    ingredientId: z.string().min(1).max(260),
    addedMl: z.number().finite().positive(),
    stockMl: z.number().finite().nonnegative()
  })
  .strict();
export const baseMixFaultSchema = z.enum([
  "BASE_MIX_CHANGED",
  "BASE_MIX_INVALID",
  "BASE_MIX_OUTPUT_INCOMPATIBLE",
  "BASE_MIX_OUTPUT_SOURCE",
  "BASE_MIX_AMBIGUOUS"
]);
export type BaseMixSpec = z.infer<typeof baseMixSpecSchema>;
export type BaseMixRow = z.infer<typeof baseMixRowSchema>;
export type BaseMixContext = z.infer<typeof baseMixContextSchema>;
export type BaseMixCommand = z.infer<typeof baseMixCommandSchema>;
export type BaseMixResult = z.infer<typeof baseMixResultSchema>;
