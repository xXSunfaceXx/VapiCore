import { z } from "zod";
import { exchangeFaultSchema } from "./exchange-contract";

export const RECIPE_FOLDER_MAX_FILES = 2000;
export const RECIPE_FOLDER_CHUNK_SIZE = 50;
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const recipeFolderOptionsSchema = z.strictObject({
  addToStash: z.boolean(),
  addToWishlist: z.boolean()
});
export const recipeFolderTokenSchema = z.strictObject({ token: z.uuid() });
export const recipeFolderStepSchema = z.strictObject({
  token: z.uuid(),
  operationId: z.uuid(),
  step: count,
  options: recipeFolderOptionsSchema
});
export const recipeFolderStateSchema = z.strictObject({
  token: z.uuid(),
  folder: z.string().max(512),
  phase: z.enum(["ready", "running", "cancelled", "complete"]),
  step: count,
  imported: count,
  skipped: count,
  renamed: count,
  ignoredFiles: count,
  files: z
    .array(
      z.strictObject({
        name: z.string().max(512),
        status: z.enum(["pending", "running", "done", "failed"]),
        imported: count,
        skipped: count,
        renamed: count,
        error: exchangeFaultSchema.nullable()
      })
    )
    .max(RECIPE_FOLDER_MAX_FILES)
});
export type RecipeFolderState = z.infer<typeof recipeFolderStateSchema>;
export type RecipeFolderOptions = z.infer<typeof recipeFolderOptionsSchema>;
export type RecipeFolderStep = z.infer<typeof recipeFolderStepSchema>;
