import { APP_UI_LANGUAGE_OPTIONS } from "../language";
import { z } from "zod";
import { shoppingSummarySchema } from "./list-actions-contract";
export const catalogQuerySchema = z
  .object({
    source: z.enum(["atf", "stash"]).optional(),
    query: z.string().trim().max(200),
    manufacturer: z.string().trim().max(256).nullable(),
    offset: z.number().int().min(0).max(100000),
    limit: z.union([z.literal(50), z.literal(100), z.literal(200), z.literal(500)]),
    language: z.enum(APP_UI_LANGUAGE_OPTIONS),
    sort: z
      .object({
        id: z.enum(["name", "manufacturer", "stock"]),
        direction: z.union([z.literal(1), z.literal(-1)])
      })
      .strict()
      .nullable()
  })
  .strict();
export const catalogTargetSchema = z
  .object({
    flavorId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    revision: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict();
export const catalogRowSchema = catalogTargetSchema
  .extend({
    name: z.string().min(1).max(512),
    manufacturer: z.string().min(1).max(256),
    stockMl: z.number().finite().nonnegative().nullable(),
    owned: z.boolean(),
    inShopping: z.boolean()
  })
  .strict();
export const stashCatalogTargetSchema = z
  .object({
    ingredientId: z.string().trim().min(1).max(260),
    revision: z.number().int().nonnegative()
  })
  .strict();
export const stashCatalogRowSchema = stashCatalogTargetSchema
  .extend({
    name: z.string().min(1).max(512),
    manufacturer: z.string().min(1).max(256),
    stockMl: z.number().finite().nonnegative().nullable(),
    owned: z.boolean(),
    inShopping: z.boolean()
  })
  .strict();
export const catalogEntrySchema = z.union([catalogRowSchema, stashCatalogRowSchema]);
export const catalogResultSchema = z
  .object({
    rows: catalogEntrySchema.array().max(500),
    total: z.number().int().min(0).max(100000),
    offset: z.number().int().min(0).max(100000),
    manufacturers: z.string().min(1).max(256).array().max(10000),
    catalogCount: z.number().int().nonnegative(),
    source: z.enum(["seed", "online", "existing", "empty", "stash"]),
    sourceUpdatedAt: z.string().nullable()
  })
  .strict()
  .refine((value) => value.rows.every((row) => "ingredientId" in row === (value.source === "stash")));
export const catalogAddSchema = catalogTargetSchema.extend({ operationId: z.uuid() }).strict();
export const catalogAddedSchema = z.object({ added: z.boolean(), row: shoppingSummarySchema }).strict();
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;
export type CatalogTarget = z.infer<typeof catalogTargetSchema>;
export type CatalogRow = z.infer<typeof catalogRowSchema>;
export type CatalogResult = z.infer<typeof catalogResultSchema>;
export type CatalogAdd = z.infer<typeof catalogAddSchema>;

export type CatalogEntry = z.infer<typeof catalogEntrySchema>;
export type StashCatalogRow = z.infer<typeof stashCatalogRowSchema>;
export type CatalogCandidate = CatalogTarget | z.infer<typeof stashCatalogTargetSchema>;
export const catalogEntryId = (entry: CatalogCandidate) =>
  "ingredientId" in entry ? "stash:" + entry.ingredientId : "atf:" + entry.flavorId;
