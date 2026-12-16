import { z } from "zod";
import { qrInputSchema } from "./recipe-qr-contract";

export const MAX_RECIPE_LINKS = 100;
export const MAX_RECIPE_TEXT_LENGTH = 500_000;
export const recipeLinkSchema = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => {
    try {
      const address = new URL(value);
      const slug = address.pathname.split("/")[2];
      return (
        address.protocol === "https:" &&
        ["alltheflavors.com", "www.alltheflavors.com"].includes(address.hostname) &&
        !address.username &&
        !address.password &&
        !address.port &&
        address.pathname.startsWith("/recipe/") &&
        Boolean(slug && decodeURIComponent(slug).trim())
      );
    } catch {
      return false;
    }
  });
export const recipeTextSchema = z.string().trim().min(1).max(MAX_RECIPE_TEXT_LENGTH);
export const textRecipeInputSchema = z.discriminatedUnion("source", [
  z
    .object({
      requestId: z.uuid(),
      source: z.literal("atf-url"),
      urls: recipeLinkSchema.array().min(1).max(MAX_RECIPE_LINKS)
    })
    .strict(),
  z.object({ requestId: z.uuid(), source: z.literal("elr-text"), text: recipeTextSchema }).strict()
]);
export const recipeInputSchema = z.discriminatedUnion("source", [
  ...textRecipeInputSchema.options,
  qrInputSchema
]);
export type TextRecipeInput = z.infer<typeof textRecipeInputSchema>;
export const recipeInputRequestSchema = z.object({ requestId: z.uuid() }).strict();
export const recipeInputFaultSchema = z.enum([
  "EXCHANGE_SOURCE_INVALID",
  "RECIPE_CLIPBOARD_EMPTY",
  "RECIPE_CLIPBOARD_FAILED",
  "RECIPE_CLIPBOARD_LIMIT",
  "EXCHANGE_ATF_TIMEOUT",
  "EXCHANGE_ATF_FAILED",
  "EXCHANGE_ATF_RATE_LIMIT",
  "EXCHANGE_BATCH_TOO_LARGE"
]);
export const recipeInputFailureSchema = z
  .object({
    index: z
      .number()
      .int()
      .min(0)
      .max(MAX_RECIPE_LINKS - 1),
    code: recipeInputFaultSchema
  })
  .strict();
export const recipeInputProgressSchema = z
  .object({
    requestId: z.uuid(),
    source: z.enum(["atf-url", "elr-text", "qr-image"]),
    phase: z.enum(["running", "finished", "cancelled"]),
    total: z.number().int().min(1).max(MAX_RECIPE_LINKS),
    completed: z.number().int().min(0).max(MAX_RECIPE_LINKS),
    failed: z.number().int().min(0).max(MAX_RECIPE_LINKS)
  })
  .strict();
export type RecipeInput = z.infer<typeof recipeInputSchema>;
export type RecipeInputProgress = z.infer<typeof recipeInputProgressSchema>;
export type RecipeInputFailure = z.infer<typeof recipeInputFailureSchema>;
