import { z } from "zod";
import { atfFlavorSlugFromUrl } from "../atf-identity";
import { percentageSchema, nonNegativeNumberSchema, positiveNumberSchema } from "../zod-helpers";
import { MAX_QR_EXPORT_BYTES } from "./qr-image";
import { storagePositionSchema } from "./storage-contract";

export const INGREDIENT_QR_PREFIX = "VAPIING1:";

const text = (limit: number) => z.string().trim().min(1).max(limit);
const days = z.number().int().nonnegative();
const details = z.object({
  stockMl: nonNegativeNumberSchema,
  lowStockMl: nonNegativeNumberSchema,
  costPerMl: nonNegativeNumberSchema,
  purchaseCost: nonNegativeNumberSchema,
  purchaseVolumeMl: nonNegativeNumberSchema,
  purchaseDate: z.iso.date(),
  vendor: text(512),
  shopUrl: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return !url.username && !url.password;
    }),
  atfUrl: text(2000).refine((value) => Boolean(atfFlavorSlugFromUrl(value))),
  note: text(200_000),
  rating: z.number().min(0).max(5),
  singlePct: percentageSchema,
  recommendedPct: percentageSchema,
  maxPct: percentageSchema,
  steepDays: z
    .strictObject({ min: days, max: days.optional() })
    .refine((range) => range.max === undefined || range.max > range.min),
  density: positiveNumberSchema,
  tags: text(4000),
  categoryNames: text(64).array().min(1).max(512),
  containerName: text(24),
  position: storagePositionSchema.unwrap().min(1)
});
const exportDetails = details.pick({ stockMl: true, atfUrl: true });
export const ingredientQrFieldSchema = exportDetails.keyof();
export const ingredientQrFields = ingredientQrFieldSchema.options;
export type IngredientQrField = z.infer<typeof ingredientQrFieldSchema>;
export const ingredientQrFieldSelectionSchema = ingredientQrFieldSchema
  .array()
  .max(ingredientQrFields.length)
  .refine((fields) => new Set(fields).size === fields.length);

const identity = {
  name: text(512),
  manufacturer: text(256),
  kind: z.enum(["Flavor", "Nicotine", "Other", "PG", "VG"]),
  pgPct: percentageSchema,
  vgPct: percentageSchema,
  nicotineMgMl: nonNegativeNumberSchema.optional()
};
// VAPIING1 images shared by earlier versions can contain the original set of optional fields.
export const ingredientQrPayloadSchema = z
  .strictObject({ ...identity, ...details.partial().shape })
  .refine(
    (row) =>
      Math.abs(row.pgPct + row.vgPct - 100) <= 0.001 &&
      (row.kind !== "PG" || (row.pgPct === 100 && row.vgPct === 0)) &&
      (row.kind !== "VG" || (row.vgPct === 100 && row.pgPct === 0)) &&
      (row.kind === "Nicotine" || row.nicotineMgMl === undefined) &&
      (!row.position || !!row.containerName) &&
      (row.kind === "Flavor" ||
        [row.singlePct, row.recommendedPct, row.maxPct, row.steepDays, row.atfUrl].every(
          (value) => value === undefined
        ))
  );
export type IngredientQrPayload = z.infer<typeof ingredientQrPayloadSchema>;
const exportPayload = z
  .strictObject({ ...identity, ...exportDetails.partial().shape })
  .pipe(ingredientQrPayloadSchema);
export type IngredientQrExport = z.input<typeof exportPayload>;

export function buildIngredientQrText(payload: IngredientQrExport) {
  if (Object.values(payload).some((value) => typeof value === "string" && value.length > MAX_QR_EXPORT_BYTES))
    throw new Error("QR_EXPORT_TOO_LARGE");
  const value = INGREDIENT_QR_PREFIX + JSON.stringify(exportPayload.parse(payload));
  if (new TextEncoder().encode(value).length > MAX_QR_EXPORT_BYTES) throw new Error("QR_EXPORT_TOO_LARGE");
  return value;
}
