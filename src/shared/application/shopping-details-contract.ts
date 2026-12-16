import { currencySchema } from "../zod-helpers";
import { z } from "zod";
import {
  storageContextSchema,
  storageContainerIdSchema,
  storagePositionSchema,
  storageRevisionSchema
} from "./storage-contract";
export const shoppingDetailsRequestSchema = z.object({ id: z.string().trim().min(1).max(260) }).strict();
const price = z.number().finite().nonnegative().nullable();
export const shoppingDetailsPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(220).optional(),
    manufacturer: z.string().trim().min(1).max(220).optional(),
    shopUrl: z
      .string()
      .trim()
      .max(2000)
      .refine((value) => {
        try {
          const url = new URL(value);
          return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
        } catch {
          return false;
        }
      })
      .nullable()
      .optional(),
    purchaseCost: price.optional(),
    purchaseVolumeMl: price.optional(),
    costPerMl: price.optional(),
    storageContainerId: storageContainerIdSchema.nullable().optional(),
    storagePosition: storagePositionSchema.optional()
  })
  .strict()
  .refine((value) => !value.storagePosition || value.storageContainerId !== null);
export const shoppingDetailsContextSchema = z
  .object({
    id: shoppingDetailsRequestSchema.shape.id,
    revision: storageRevisionSchema,
    name: z.string(),
    manufacturer: z.string(),
    shopUrl: z.string().nullable(),
    purchaseCost: price,
    purchaseVolumeMl: price,
    costPerMl: price,
    storageContainerId: storageContainerIdSchema.nullable(),
    storagePosition: z.string().nullable(),
    storageEditable: z.boolean(),
    stockMl: z.number().finite().nonnegative().nullable(),
    currency: currencySchema,
    storage: storageContextSchema
  })
  .strict();
export const shoppingDetailsCommandSchema = shoppingDetailsRequestSchema
  .extend({
    operationId: z.uuid(),
    revision: storageRevisionSchema,
    patch: shoppingDetailsPatchSchema.refine((value) => Object.keys(value).length > 0)
  })
  .strict();
export type ShoppingDetailsContext = z.infer<typeof shoppingDetailsContextSchema>;
export type ShoppingDetailsCommand = z.infer<typeof shoppingDetailsCommandSchema>;
export type ShoppingDetailsPatch = z.infer<typeof shoppingDetailsPatchSchema>;
