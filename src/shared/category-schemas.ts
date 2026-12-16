import { z } from "zod";

const categoryIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/);
const iconSchema = z
  .string()
  .max(256)
  .refine(
    (value) =>
      value === "" ||
      /^custom-category-icon:[a-z0-9][a-z0-9-]{0,47}$/.test(value) ||
      (!value.includes("..") && /^(?:(?:category-icons|openmoji)\/)?[A-Za-z0-9/_.() -]+\.svg$/i.test(value))
  );

export const categoryRecordSchema = z
  .object({
    id: categoryIdSchema,
    label: z.string().max(64),
    iconFile: iconSchema,
    builtIn: z.boolean(),
    customLabel: z.boolean().default(false),
    customIcon: z.boolean().optional()
  })
  .strict();

export type CategoryRecord = z.infer<typeof categoryRecordSchema>;

export const categoryCatalogSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    entries: z.array(categoryRecordSchema).max(512)
  })
  .strict();

export type CategoryCatalog = z.infer<typeof categoryCatalogSchema>;

export const categoryCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), id: categoryIdSchema }).strict(),
  z
    .object({
      kind: z.literal("patch"),
      id: categoryIdSchema,
      patch: z
        .object({ label: z.string().trim().min(1).max(64).optional(), iconFile: iconSchema.optional() })
        .strict()
    })
    .strict(),
  z.object({ kind: z.literal("delete"), id: categoryIdSchema }).strict(),
  z.object({ kind: z.literal("reset"), expectedRevision: z.number().int().nonnegative() }).strict()
]);

export type CategoryCommand = z.infer<typeof categoryCommandSchema>;
