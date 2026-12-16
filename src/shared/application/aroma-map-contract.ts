import { DRAWER_PAGE_SIZE } from "../constants";
import { z } from "zod";
import { ratingFilterSchema } from "./list-state-contract";

export const AROMA_MAP_WARNING_NODE_LIMIT = 250;
export const AROMA_MAP_WARNING_EDGE_LIMIT = 2500;
export const AROMA_MAP_EXCLUDED_LIMIT = 10000;
export const AROMA_MAP_COMBINATION_LIMIT = 10000;
export const AROMA_MAP_RETAINED_RECIPE_LIMIT = 2000;
export const AROMA_MAP_RETAINED_MEMBERSHIP_LIMIT = 20000;
export const AROMA_MAP_CHOICES_RETAIN_LIMIT = 2000;
export const AROMA_MAP_CHOICES_TEXT_RETAIN_LIMIT = 500000;
export const aromaMapGraphRequiresRelease = (graph: {
  nodes: readonly unknown[];
  edges: readonly unknown[];
}) => graph.nodes.length > AROMA_MAP_WARNING_NODE_LIMIT || graph.edges.length > AROMA_MAP_WARNING_EDGE_LIMIT;
export const AROMA_MAP_BASE_FILTERS = [
  { key: "includePg", kind: "PG" },
  { key: "includeVg", kind: "VG" },
  { key: "includeVpg", kind: "Other" },
  { key: "includeNicotine", kind: "Nicotine" }
] as const;
const id = z.string().min(1).max(260);
export const aromaMapExcludedIdsSchema = z
  .array(id)
  .max(AROMA_MAP_EXCLUDED_LIMIT)
  .refine((value) => new Set(value).size === value.length);
export const aromaMapCombinationIdsSchema = z
  .array(id)
  .max(AROMA_MAP_COMBINATION_LIMIT)
  .refine((value) => new Set(value).size === value.length)
  .transform((value) => [...value].sort());
const count = z.number().int().nonnegative();
const name = z.string().max(2048);
export const aromaMapSelectionSchema = z
  .strictObject({
    focusId: id.nullable().default(null),
    combinationIds: aromaMapCombinationIdsSchema.default([]),
    excludedIds: aromaMapExcludedIdsSchema.default([]),
    minSharedRecipes: count.max(Number.MAX_SAFE_INTEGER).default(0),
    recipeRating: ratingFilterSchema.default(""),
    categories: z.array(z.string().max(48)).max(512).default([]),
    recipeCategories: z.array(z.string().min(1).max(48)).max(512).default([]),
    tags: z.array(z.string().min(1).max(2048)).max(100).default([]),
    partners: z.boolean().default(false),
    includePg: z.boolean().default(false),
    includeVg: z.boolean().default(false),
    includeVpg: z.boolean().default(false),
    includeNicotine: z.boolean().default(false),
    selectedIds: z.array(id).max(2).default([])
  })
  .refine((value) => new Set(value.selectedIds).size === value.selectedIds.length)
  .refine((value) => !value.focusId || value.combinationIds.length === 0);
export const aromaMapNodeSchema = z.strictObject({
  id,
  name,
  manufacturer: name,
  kind: z.enum(["Flavor", "Nicotine", "PG", "VG", "Other"]),
  categories: z.array(z.string().max(48)).max(512),
  recipes: count,
  connections: count.optional(),
  context: z.boolean()
});
export const aromaMapResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("disabled") }),
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({
    status: z.literal("confirmation"),
    token: z.uuid(),
    recipes: count,
    nodes: count,
    connections: count
  }),
  z.strictObject({
    status: z.literal("ready"),
    releaseOnHide: z.boolean().optional(),
    selection: aromaMapSelectionSchema,
    nodes: z.array(aromaMapNodeSchema),
    edges: z.array(z.strictObject({ id: z.string().max(1200), source: id, target: id, recipes: count })),
    tags: z.array(name).max(5000),
    referenceMax: count,
    totalNodes: count,
    totalEdges: count,
    matchedRecipes: count.optional(),
    displayedRecipes: count.optional(),
    totalFlavors: count.optional(),
    displayedFlavors: count.optional(),
    recipes: z.array(z.strictObject({ id, name, rating: z.number().finite().min(0).max(5) })).max(1000),
    totalRecipes: count,
    tagsLimited: z.boolean()
  })
]);
export type AromaMapSelection = z.infer<typeof aromaMapSelectionSchema>;
export const aromaMapFocusIds = (
  selection: Pick<AromaMapSelection, "focusId" | "combinationIds">
): string[] =>
  selection.combinationIds.length ? selection.combinationIds : selection.focusId ? [selection.focusId] : [];
export type AromaMapResult = z.infer<typeof aromaMapResultSchema>;
export type AromaMapData = Extract<AromaMapResult, { status: "ready" }>;
export type AromaMapNode = z.infer<typeof aromaMapNodeSchema>;

export const aromaMapRequestSchema = z.strictObject({
  requestId: z.uuid(),
  selection: aromaMapSelectionSchema,
  confirmation: z.uuid().nullable().default(null)
});
export const aromaMapCancelSchema = z.strictObject({ requestId: z.uuid() });
const page = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const pageSize = z.union([z.literal(25), z.literal(50), z.literal(100)]);
export const aromaTableRequestSchema = z.strictObject({
  requestId: z.uuid(),
  selection: aromaMapSelectionSchema,
  page: page.default(1),
  pageSize: pageSize.default(50),
  sort: z.enum(["recipes", "connections", "name", "manufacturer"]).default("recipes"),
  direction: z.enum(["asc", "desc"]).default("desc")
});
export const aromaTableResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("disabled") }),
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({
    status: z.literal("ready"),
    selection: aromaMapSelectionSchema,
    rows: z.array(aromaMapNodeSchema).max(100),
    focus: aromaMapNodeSchema.nullable(),
    focusNodes: z.array(aromaMapNodeSchema).optional(),
    page,
    pageSize,
    totalRows: count,
    totalRecipes: count,
    totalFlavors: count,
    totalEdges: count,
    referenceMax: count
  })
]);
export type AromaTableRequest = z.infer<typeof aromaTableRequestSchema>;
export type AromaTableResult = z.infer<typeof aromaTableResultSchema>;
export type AromaTableData = Extract<AromaTableResult, { status: "ready" }>;
const detailsPageSize = z.union([z.literal(DRAWER_PAGE_SIZE), pageSize]);
export const aromaMapDetailsRequestSchema = z.strictObject({
  selection: aromaMapSelectionSchema,
  view: z.enum(["graph", "table"]).default("graph"),
  page: page.default(1),
  pageSize: detailsPageSize.default(50)
});
export const aromaMapChoicesSchema = z.strictObject({
  enabled: z.boolean(),
  releaseOnHide: z.boolean().optional(),
  rows: z.array(aromaMapNodeSchema.pick({ id: true, name: true, manufacturer: true, kind: true })),
  tags: z.array(name).max(5000),
  tagsLimited: z.boolean()
});
export const aromaMapDetailsSchema = z.strictObject({
  enabled: z.boolean(),
  stale: z.boolean().default(false),
  recipes: z.array(z.strictObject({ id, name, rating: z.number().finite().min(0).max(5) })).max(100),
  totalRecipes: count,
  page,
  pageSize: detailsPageSize
});
export type AromaMapChoices = z.infer<typeof aromaMapChoicesSchema>;
export type AromaMapDetails = z.infer<typeof aromaMapDetailsSchema>;
