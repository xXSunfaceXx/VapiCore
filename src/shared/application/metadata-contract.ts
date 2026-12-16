import { currencySchema } from "../zod-helpers";
import {
  storageContainerIdSchema,
  storagePositionSchema,
  storageRevisionSchema,
  storageContextSchema
} from "./storage-contract";
import { roundTo } from "../utils/math";
import { z } from "zod";
import { categoryCatalogSchema, categoryRecordSchema } from "../category-schemas";

const identity = z.string().trim().min(1).max(260);
const group = z.enum(["ingredients", "recipes", "premixes"]);
const unique = <Entry>(entries: Entry[], id: (entry: Entry) => string) =>
  new Set(entries.map(id)).size === entries.length;
export const metadataSelectionSchema = z
  .object({
    group,
    ids: identity
      .array()
      .min(1)
      .max(5000)
      .refine((ids) => unique(ids, (id) => id))
  })
  .strict();
const targetSchema = z
  .object({
    id: identity,
    revision: z.number().int().nonnegative(),
    name: z.string().max(1000),
    manufacturer: z.string().max(1000),
    storageContainerId: storageContainerIdSchema.nullable(),
    storagePosition: storagePositionSchema,
    stockMl: z.number().finite().nonnegative().nullable(),
    rating: z.number().min(0).max(5),
    categories: z.string().max(128).array().max(512)
  })
  .strict();
export const metadataContextSchema = z
  .object({
    group,
    targets: targetSchema.array().min(1).max(5000),
    currency: currencySchema,
    stockEditable: z.boolean(),
    storageEditable: z.boolean(),
    storage: storageContextSchema,
    catalog: categoryCatalogSchema
  })
  .strict();
const decimal = (scale: number, minimum: number, maximum: number) =>
  z
    .number()
    .finite()
    .min(minimum)
    .max(maximum)
    .refine((value) => Math.abs(value - roundTo(value, scale)) < 1e-8);
export const metadataPatchSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("storage"),
      keepPackagePositions: z.literal(true).optional(),
      storageRevision: storageRevisionSchema,
      containerId: storageContainerIdSchema.nullable(),
      positions: z
        .object({ id: identity, position: storagePositionSchema })
        .strict()
        .array()
        .min(1)
        .max(5000)
        .refine((rows) => unique(rows, (row) => row.id))
    })
    .strict()
    .refine(
      (value) =>
        (value.containerId !== null && !value.keepPackagePositions) ||
        value.positions.every((row) => row.position === null)
    ),
  z
    .object({
      action: z.literal("stock"),
      stockDeltaMl: decimal(3, -1_000_000, 1_000_000).refine((value) => Math.abs(value) >= 0.001)
    })
    .strict(),
  z
    .object({
      action: z.literal("price"),
      purchaseCost: decimal(2, 0, 1_000_000_000),
      purchaseVolumeMl: decimal(3, 0.001, 1_000_000),
      currency: currencySchema
    })
    .strict()
    .refine((value) => value.purchaseCost / value.purchaseVolumeMl <= 1_000_000),
  z.object({ action: z.literal("rating"), rating: z.number().min(0).max(5) }).strict(),
  z
    .object({
      action: z.literal("category"),
      categories: categoryRecordSchema.shape.id
        .array()
        .max(512)
        .refine((ids) => unique(ids, (id) => id))
    })
    .strict()
]);
export const metadataCommandSchema = z
  .object({
    operationId: z.uuid(),
    group,
    targets: targetSchema
      .pick({ id: true, revision: true })
      .array()
      .min(1)
      .max(5000)
      .refine((targets) => unique(targets, (target) => target.id)),
    catalogRevision: z.number().int().nonnegative(),
    patch: metadataPatchSchema
  })
  .strict()
  .refine((value) => {
    if (value.patch.action === "price" && value.group !== "ingredients") return false;
    if (["stock", "storage"].includes(value.patch.action) && value.group === "recipes") return false;
    if (value.patch.action !== "storage") return true;
    if (value.patch.keepPackagePositions && value.group !== "ingredients") return false;
    const targets = new Set(value.targets.map((row) => row.id));
    return (
      value.patch.positions.length === targets.size &&
      value.patch.positions.every((row) => targets.has(row.id))
    );
  });
export type MetadataSelection = z.infer<typeof metadataSelectionSchema>;
export type MetadataContext = z.infer<typeof metadataContextSchema>;
export type MetadataCommand = z.infer<typeof metadataCommandSchema>;
export type MetadataPatch = z.infer<typeof metadataPatchSchema>;
export type MetadataAction = MetadataPatch["action"];
