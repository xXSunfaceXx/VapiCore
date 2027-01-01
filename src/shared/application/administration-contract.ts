import { z } from "zod";
import { categoryCatalogSchema, categoryCommandSchema } from "../category-schemas";
import { normalizeManufacturerIdentityLabel } from "../manufacturer";

const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const MAX_CATEGORY_ICON_SOURCE_BYTES = 5 * 1024 * 1024;
export const categoryIconFileTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml"
} as const;
export const categoryIconExtensionSchema = z.enum(
  Object.keys(categoryIconFileTypes) as Array<keyof typeof categoryIconFileTypes>
);
export const categoryIconSelectionSchema = z
  .union([
    z.strictObject({
      extension: categoryIconExtensionSchema,
      base64: z
        .string()
        .min(4)
        .max(Math.ceil(MAX_CATEGORY_ICON_SOURCE_BYTES / 3) * 4)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/)
    }),
    z.strictObject({ error: z.enum(["size", "format"]) })
  ])
  .nullable();
export const categoryIconDataSchema = z
  .string()
  .max(32768)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/);
export const categoryIconsSchema = z
  .record(z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/), categoryIconDataSchema)
  .refine((value) => Object.keys(value).length <= 512);
export const categoryIconLibrarySchema = z
  .record(z.string().regex(/^[a-f0-9]{64}$/), categoryIconDataSchema)
  .refine((value) => Object.keys(value).length <= 512);
const manufacturerCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .transform(normalizeManufacturerIdentityLabel)
  .pipe(z.string().min(1).max(256));
export const manufacturerPreferencesSchema = z
  .object({
    enabled: manufacturerCodeSchema.array().max(10000).nullable(),
    custom: z
      .object({ code: manufacturerCodeSchema, name: z.string().trim().min(1).max(256) })
      .strict()
      .array()
      .max(1000)
  })
  .strict();
export const manufacturerContextSchema = z
  .object({
    revision: revisionSchema,
    entries: z
      .object({ code: z.string(), name: z.string(), custom: z.boolean(), enabled: z.boolean() })
      .strict()
      .array()
      .max(10000)
  })
  .strict();
export const manufacturerChangeSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("save"),
      code: manufacturerCodeSchema,
      name: z.string().trim().max(256),
      enabled: z.boolean().optional()
    })
    .strict(),
  z.object({ kind: z.literal("delete"), code: manufacturerCodeSchema }).strict(),
  z.object({ kind: z.literal("toggle"), code: manufacturerCodeSchema, enabled: z.boolean() }).strict(),
  z.object({ kind: z.literal("all"), enabled: z.boolean() }).strict()
]);
export const manufacturerCommandSchema = z
  .object({ operationId: z.uuid(), revision: revisionSchema, change: manufacturerChangeSchema })
  .strict();
export const categoryAdministrationSchema = z
  .object({
    revision: revisionSchema,
    catalog: categoryCatalogSchema,
    icons: categoryIconsSchema,
    library: categoryIconLibrarySchema.default({})
  })
  .strict();
export const categoryAdministrationCommandSchema = z
  .object({
    operationId: z.uuid(),
    revision: revisionSchema,
    change: z.union([
      categoryCommandSchema,
      z.object({ kind: z.literal("deleteIcon"), iconId: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
      z
        .object({
          kind: z.literal("reuseIcon"),
          id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
          iconId: z.string().regex(/^[a-f0-9]{64}$/)
        })
        .strict(),
      z
        .object({
          kind: z.literal("upload"),
          id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
          dataUrl: categoryIconDataSchema
        })
        .strict()
    ])
  })
  .strict();
export type ManufacturerContext = z.infer<typeof manufacturerContextSchema>;
export type ManufacturerCommand = z.infer<typeof manufacturerCommandSchema>;
export type CategoryAdministration = z.infer<typeof categoryAdministrationSchema>;
export type CategoryAdministrationCommand = z.infer<typeof categoryAdministrationCommandSchema>;
export const manufacturerEnabled = (code: string, enabled: string[] | null) =>
  enabled === null || enabled.includes(normalizeManufacturerIdentityLabel(code));
