import { currencySchema } from "../zod-helpers";
import { z } from "zod";
import { metadataPatchSchema } from "./metadata-contract";
import { packageEntrySchema } from "./packages-contract";
import {
  storageContextSchema,
  storageRevisionSchema,
  storageContainerIdSchema,
  storagePositionSchema
} from "./storage-contract";
import { roundTo } from "../utils/math";
export const shoppingIntakeRequestSchema = z.object({ id: z.string().trim().min(1).max(260) }).strict();
export const shoppingIntakeContextSchema = z
  .object({
    id: shoppingIntakeRequestSchema.shape.id,
    name: z.string(),
    manufacturer: z.string(),
    revision: storageRevisionSchema,
    packageManagementEnabled: z.boolean(),
    currency: currencySchema,
    stockMl: z.number().finite().nonnegative(),
    hasIngredient: z.boolean(),
    purchaseCost: z.number().finite().nonnegative().nullable(),
    purchaseVolumeMl: z.number().finite().nonnegative().nullable(),
    storageContainerId: storageContainerIdSchema.nullable(),
    storagePosition: storagePositionSchema,
    storage: storageContextSchema
  })
  .strict();
const priceSchema = z
  .object({
    purchaseCost: metadataPatchSchema.options[2].shape.purchaseCost,
    purchaseVolumeMl: metadataPatchSchema.options[2].shape.purchaseVolumeMl
  })
  .strict()
  .refine((value) => value.purchaseCost / value.purchaseVolumeMl <= 1_000_000);
const packageRows = packageEntrySchema
  .array()
  .min(1)
  .max(500)
  .refine(
    (rows) =>
      new Set(rows.map((row) => row.id)).size === rows.length &&
      rows.every((row) => row.id.length <= 128) &&
      roundTo(
        rows.reduce((total, row) => total + row.remaining_ml, 0),
        6
      ) > 0.0005
  );
export const shoppingIntakeCommandSchema = z
  .object({
    operationId: z.uuid(),
    id: shoppingIntakeRequestSchema.shape.id,
    revision: storageRevisionSchema,
    purchase: priceSchema.nullable(),
    preserveIngredientPrice: z.literal(true).optional(),
    change: z.discriminatedUnion("mode", [
      z
        .object({ mode: z.literal("stock"), deltaMl: metadataPatchSchema.options[1].shape.stockDeltaMl })
        .strict(),
      z.object({ mode: z.literal("packages"), packages: packageRows }).strict(),
      z.object({ mode: z.literal("price") }).strict()
    ])
  })
  .strict()
  .refine((value) => !value.preserveIngredientPrice || value.purchase === null)
  .refine((value) => value.change.mode !== "stock" || value.change.deltaMl > 0 || value.purchase === null)
  .refine((value) => value.change.mode !== "price" || value.purchase !== null);
export const shoppingIntakeResultSchema = z
  .object({
    id: shoppingIntakeRequestSchema.shape.id,
    ingredientId: z.string().min(1).max(260).nullable(),
    stockMl: z.number().finite().nonnegative(),
    removed: z.boolean(),
    packageCount: z.number().int().min(0).max(500)
  })
  .strict();
export type ShoppingIntakeContext = z.infer<typeof shoppingIntakeContextSchema>;
export type ShoppingIntakeCommand = z.infer<typeof shoppingIntakeCommandSchema>;
export type ShoppingIntakeResult = z.infer<typeof shoppingIntakeResultSchema>;
