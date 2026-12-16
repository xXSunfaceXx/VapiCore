import { z } from "zod";

export const shoppingMissingRequestSchema = z.object({ requestId: z.uuid() }).strict();
export const shoppingMissingProgressSchema = shoppingMissingRequestSchema
  .extend({
    completed: z.number().int().nonnegative().safe(),
    total: z.number().int().nonnegative().safe()
  })
  .strict()
  .refine((value) => value.completed <= value.total);
export type ShoppingMissingProgress = z.infer<typeof shoppingMissingProgressSchema>;

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export const shoppingMissingTargetSchema = z.object({ id: fingerprint, revision: fingerprint }).strict();
export const shoppingMissingRowSchema = shoppingMissingTargetSchema
  .extend({
    name: z.string().trim().min(1).max(512),
    manufacturer: z.string().trim().max(256)
  })
  .strict();
export const shoppingMissingRowsSchema = shoppingMissingRowSchema
  .array()
  .max(5000)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length);
export const shoppingMissingCommandSchema = z
  .object({
    operationId: z.uuid(),
    targets: shoppingMissingTargetSchema
      .array()
      .min(1)
      .max(5000)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length)
  })
  .strict();
export const shoppingMissingResultSchema = z.object({ added: z.number().int().min(1).max(5000) }).strict();
export type ShoppingMissingRow = z.infer<typeof shoppingMissingRowSchema>;
export type ShoppingMissingCommand = z.infer<typeof shoppingMissingCommandSchema>;
export type ShoppingMissingResult = z.infer<typeof shoppingMissingResultSchema>;
