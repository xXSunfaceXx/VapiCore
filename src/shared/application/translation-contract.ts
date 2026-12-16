import { z } from "zod";
import { translationEntrySchema, translationLanguageSchema } from "../user-translations";
export const translationPickSchema = z.object({ language: translationLanguageSchema.optional() }).strict();
export const translationTokenSchema = z.object({ token: z.uuid() }).strict();
export const translationPreviewSchema = z
  .object({
    token: z.uuid(),
    entry: translationEntrySchema,
    previousRevision: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable()
  })
  .strict();
export const translationRemoveSchema = z
  .object({
    operationId: z.uuid(),
    language: translationLanguageSchema,
    revision: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict();
export const translationTemplateSchema = z.object({ language: translationLanguageSchema }).strict();
export const translationFaultSchema = z.enum([
  "TRANSLATION_INVALID",
  "TRANSLATION_IO",
  "TRANSLATION_LIMIT",
  "TRANSLATION_CONFLICT",
  "TRANSLATION_BUSY",
  "TRANSLATION_UNAVAILABLE",
  "TRANSLATION_EXPIRED"
]);
export type TranslationPreview = z.infer<typeof translationPreviewSchema>;
export type TranslationRemoval = z.infer<typeof translationRemoveSchema>;
export type TranslationFault = z.infer<typeof translationFaultSchema>;
