import { z } from "zod";

const count = z.number().int().nonnegative().max(1_000_000);
const timestamp = z.iso.datetime().nullable();
export const networkFaultSchema = z.enum(["NETWORK_DISABLED", "NETWORK_CHANGED", "NETWORK_BUSY"]);
export const networkPermissionSchema = z
  .object({
    enabled: z.boolean(),
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict();
export const catalogUpdateSelectionSchema = z
  .object({ catalog: z.boolean(), curves: z.enum(["none", "owned", "all"]) })
  .strict();
export type CatalogUpdateSelection = z.infer<typeof catalogUpdateSelectionSchema>;
export const defaultCatalogUpdateSelection = (): CatalogUpdateSelection => ({
  catalog: false,
  curves: "none"
});
export const catalogUpdateRequestSchema = z
  .object({
    operationId: z.uuid(),
    expectedJobId: z.uuid().nullable(),
    selection: catalogUpdateSelectionSchema
  })
  .strict()
  .refine((request) => request.selection.catalog || request.selection.curves !== "none");
export const catalogCancelRequestSchema = z.object({ jobId: z.uuid() }).strict();
export const catalogJobSchema = z
  .object({
    id: z.uuid().nullable(),
    phase: z.enum(["idle", "running", "succeeded", "partial", "failed", "cancelled"]),
    stage: z.enum(["catalog", "curves"]).default("catalog"),
    curveOffset: count.default(0),
    curveTotal: count.nullable().default(null),
    updatedStatistics: count.default(0),
    updatedFlavors: count.default(0),
    updatedVendors: count.default(0),
    unmatchedIngredients: count.default(0),
    offset: count,
    total: count.nullable(),
    newFlavors: count,
    newVendors: count,
    skippedStatistics: count,
    skippedEntries: count,
    retryAttempt: z.number().int().min(0).max(6),
    retryAt: timestamp,
    error: z.enum(["timeout", "transport", "rate-limit", "http", "invalid-response", "storage"]).nullable()
  })
  .strict()
  .refine(
    (job) =>
      (job.phase === "idle" ? job.id === null : job.id !== null) &&
      (job.phase === "failed" ? job.error !== null : job.error === null) &&
      job.skippedEntries <= job.offset &&
      job.skippedStatistics + job.updatedStatistics <= job.curveOffset &&
      (job.curveTotal === null || job.curveOffset <= job.curveTotal) &&
      (job.phase !== "partial" ||
        job.skippedStatistics + job.skippedEntries + job.unmatchedIngredients > 0) &&
      (job.phase !== "succeeded" ||
        job.skippedStatistics + job.skippedEntries + job.unmatchedIngredients === 0) &&
      (job.phase === "running" || job.retryAt === null)
  );
export const networkStateSchema = z
  .object({
    enabled: z.boolean(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    count,
    lastSuccessAt: timestamp,
    seedUpdatedAt: timestamp,
    statisticsUpdatedAt: timestamp.default(null),
    selection: catalogUpdateSelectionSchema.default(defaultCatalogUpdateSelection),
    job: catalogJobSchema
  })
  .strict();
export const idleCatalogJob = (): CatalogJob => ({
  id: null,
  phase: "idle",
  stage: "catalog",
  curveOffset: 0,
  curveTotal: null,
  updatedStatistics: 0,
  updatedFlavors: 0,
  updatedVendors: 0,
  unmatchedIngredients: 0,
  offset: 0,
  total: null,
  newFlavors: 0,
  newVendors: 0,
  skippedStatistics: 0,
  skippedEntries: 0,
  retryAttempt: 0,
  retryAt: null,
  error: null
});
export type CatalogJob = z.infer<typeof catalogJobSchema>;
export type NetworkState = z.infer<typeof networkStateSchema>;
export type CatalogUpdateRequest = z.infer<typeof catalogUpdateRequestSchema>;
