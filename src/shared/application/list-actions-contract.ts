import { z } from "zod";
import { storageAssignmentSchema } from "../storage-location";
import { metadataSelectionSchema } from "./metadata-contract";

export const listActionSelectionSchema = metadataSelectionSchema.extend({
  group: z.enum(["ingredients", "recipes", "premixes", "shopping", "liquids"])
});
export type ListActionSelection = z.infer<typeof listActionSelectionSchema>;
export const listActionSchema = z.enum([
  "delete",
  "shopping",
  "ingredients",
  "recipe-shopping",
  "empty-stock"
]);
export const listActionCommandSchema = z
  .object({
    operationId: z.uuid(),
    action: listActionSchema,
    group: listActionSelectionSchema.shape.group,
    targets: z
      .object({ id: z.string().trim().min(1).max(260), revision: z.number().int().nonnegative() })
      .strict()
      .array()
      .min(1)
      .max(5000)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length)
  })
  .strict()
  .refine((value) => {
    if (value.action === "ingredients") return value.group === "shopping";
    if (value.action === "shopping") return value.group === "ingredients";
    if (value.action === "recipe-shopping")
      return ["recipes", "premixes"].includes(value.group) && value.targets.length === 1;
    if (value.action === "empty-stock") return value.group === "premixes" && value.targets.length === 1;
    return true;
  });
export const listActionResultSchema = z
  .object({
    action: listActionSchema,
    selected: z.number().int().min(1).max(5000),
    changed: z.number().int().min(0).max(5000),
    matched: z.number().int().min(0).max(5000).optional()
  })
  .strict()
  .refine((value) => {
    if (value.action === "recipe-shopping")
      return value.selected === 1 && value.matched !== undefined && value.changed <= value.matched;
    if (value.matched !== undefined || value.changed > value.selected) return false;
    if (value.action === "empty-stock") return value.selected === 1 && value.changed === 1;
    return value.action !== "delete" || value.changed === value.selected;
  });
export const shoppingSummarySchema = z
  .object({
    owned: z.boolean().optional(),
    has_shop_url: z.boolean().optional(),
    shop_url: z.string().max(2000).nullable().optional(),
    storage_locations: storageAssignmentSchema.array().optional(),
    id: z.string().min(1).max(260),
    name: z.string(),
    manufacturer: z.string(),
    cost_per_ml: z.number().finite().nonnegative().nullable().optional(),
    stock_ml: z.number().finite().nonnegative().nullable(),
    row_revision: z.number().int().nonnegative()
  })
  .strict();
export type ListAction = z.infer<typeof listActionSchema>;
export type ListActionCommand = z.infer<typeof listActionCommandSchema>;
export type ListActionResult = z.infer<typeof listActionResultSchema>;
export type ShoppingSummary = z.infer<typeof shoppingSummarySchema>;
