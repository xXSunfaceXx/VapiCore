import { z } from "zod";
import { ingredientQrFieldSelectionSchema } from "./ingredient-qr";
import {
  MAX_QR_IMAGE_BYTES,
  MAX_QR_TEXT_BYTES,
  MAX_QR_EXPORT_BYTES,
  MAX_QR_EXPORT_PNG_BYTES
} from "./qr-image";
export const qrFaultSchema = z.enum([
  "QR_IMAGE_INVALID",
  "QR_IMAGE_LIMIT",
  "QR_NO_CODE",
  "QR_UNSUPPORTED",
  "QR_TIMEOUT",
  "QR_EXPORT_TOO_LARGE",
  "QR_COPY_FAILED"
]);
const base64 = z
  .string()
  .min(4)
  .max(Math.ceil(MAX_QR_IMAGE_BYTES / 3) * 4)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);
export const qrImageSchema = z.object({ token: z.uuid(), base64 }).strict();
export const qrInputSchema = z
  .object({
    requestId: z.uuid(),
    source: z.literal("qr-image"),
    token: z.uuid(),
    text: z
      .string()
      .trim()
      .min(1)
      .max(MAX_QR_TEXT_BYTES)
      .refine((value) => new TextEncoder().encode(value).length <= MAX_QR_TEXT_BYTES)
  })
  .strict();
const id = z.string().trim().min(1).max(260);
export const qrCopyRequestSchema = z.strictObject({ id, group: z.enum(["ingredients", "recipes"]) });
export type QrCopyRequest = z.infer<typeof qrCopyRequestSchema>;
export const qrExportRequestSchema = z.union([
  z.strictObject({ id, group: z.enum(["recipes", "premixes"]) }),
  z.strictObject({ id, group: z.literal("ingredients"), fields: ingredientQrFieldSelectionSchema })
]);
export const qrExportPreviewSchema = z
  .object({
    token: z.uuid(),
    name: z.string().min(1).max(512),
    availableFields: ingredientQrFieldSelectionSchema.optional(),
    dataUrl: z
      .string()
      .max("data:image/png;base64,".length + Math.ceil(MAX_QR_EXPORT_PNG_BYTES / 3) * 4)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/)
  })
  .strict();
export const qrFinishSchema = z.object({ token: z.uuid(), action: z.enum(["save", "copy"]) }).strict();
export const qrRenderTextSchema = z
  .string()
  .min(1)
  .max(MAX_QR_EXPORT_BYTES)
  .refine((value) => new TextEncoder().encode(value).length <= MAX_QR_EXPORT_BYTES);
export type QrImage = z.infer<typeof qrImageSchema>;
export type QrExportRequest = z.infer<typeof qrExportRequestSchema>;
export type QrExportPreview = z.infer<typeof qrExportPreviewSchema>;
