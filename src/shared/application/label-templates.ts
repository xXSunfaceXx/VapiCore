import { z } from "zod";
import { findBundledCategoryIcon } from "../category-catalog";

export const labelFields = [
  "name",
  "art",
  "menge",
  "nikotin",
  "verhaeltnis",
  "datum",
  "reif",
  "reifetage",
  "charge",
  "hersteller",
  "dosierung",
  "notiz"
] as const;
export type LabelField = (typeof labelFields)[number];
export type PartKind = LabelField | "logo" | "qr" | "symbol" | "frei";
export const maxLabelParts = 30;
export const maxLabelTemplates = 64;
export const paperLimits = { width: [25, 210], height: [15, 150] } as const;
const paperSize = {
  width: z.number().min(paperLimits.width[0]).max(paperLimits.width[1]),
  height: z.number().min(paperLimits.height[0]).max(paperLimits.height[1])
};
export const labelPrintJobSchema = z.strictObject({
  mode: z.enum(["printer", "pdf"]),
  ...paperSize,
  copies: z.number().int().min(1).max(99)
});
export type LabelPrintJob = z.infer<typeof labelPrintJobSchema>;

// Chromium rounds PDF page boundaries. Keep a small bleed at the right and
// bottom of the intermediate page only, then trim it to the label dimensions.
export function labelPrintPaper(job: LabelPrintJob) {
  const bleed = job.mode === "pdf" ? 1 : 0;
  return { width: job.width + bleed, height: job.height + bleed };
}

export function partLimits(k: PartKind): [number, number] {
  return k === "symbol" ? [1, 150] : k === "qr" ? [9, 150] : k === "logo" ? [2, 42] : [4, 96];
}
export const templateKey = (s: string) => s.trim().normalize("NFC").toLowerCase();
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const title = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((s) => !/[\p{Cc}]/u.test(s));
const item = z
  .strictObject({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    k: z.enum([...labelFields, "logo", "qr", "symbol", "frei"]),
    x: z.number().min(0).max(210),
    y: z.number().min(0).max(150),
    size: z.number().positive(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    ink: color.optional(),
    bg: color.optional(),
    icon: z
      .string()
      .max(200)
      .refine((path) => !!findBundledCategoryIcon(path))
      .optional(),
    text: z.string().max(96).optional(),
    payload: z.string().trim().min(1).max(240).optional()
  })
  .refine((p) => {
    const [min, max] = partLimits(p.k);
    return (
      p.size >= min &&
      p.size <= max &&
      (p.k === "symbol") === (p.icon !== undefined) &&
      (p.k === "qr" || p.payload === undefined) &&
      (p.k === "frei" ? !!p.text?.trim() : p.text === undefined)
    );
  });
export const labelTemplateSchema = z
  .strictObject({
    title,
    ml: z.number().int().min(0).max(1000),
    ...paperSize,
    color: color.nullable(),
    items: z.array(item).max(maxLabelParts)
  })
  .refine(
    ({ items }) =>
      new Set(items.map((p) => p.id)).size === items.length &&
      new Set(items.map((p) => (p.k === "symbol" || p.k === "frei" ? p.k + p.id : p.k))).size === items.length
  );
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const labelTemplatesSchema = z.strictObject({
  revision,
  templates: z
    .array(labelTemplateSchema)
    .max(maxLabelTemplates)
    .refine((ts) => new Set(ts.map((t) => templateKey(t.title))).size === ts.length)
});
export const changeLabelTemplateSchema = z.strictObject({
  operationId: z.uuid(),
  revision,
  change: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("delete"), title }),
    z.strictObject({ kind: z.literal("save"), template: labelTemplateSchema, overwrite: z.boolean() })
  ])
});
export type LabelPart = z.infer<typeof item>;
export type LabelTemplate = z.infer<typeof labelTemplateSchema>;
export type LabelTemplates = z.infer<typeof labelTemplatesSchema>;
export type LabelTemplateCommand = z.infer<typeof changeLabelTemplateSchema>;
