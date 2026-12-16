import { z } from "zod";

export const featureKeys = [
  "inventoryAutomationEnabled",
  "packageManagementEnabled",
  "recipePackageManagementEnabled",
  "statisticsEnabled",
  "aromaMapEnabled"
] as const;
export const featureKeySchema = z.enum(featureKeys);
export const isPackageFeature = (key: FeatureKey) =>
  key === "packageManagementEnabled" || key === "recipePackageManagementEnabled";
export const featureStateSchema = z
  .object({
    values: z
      .object({
        inventoryAutomationEnabled: z.boolean(),
        packageManagementEnabled: z.boolean(),
        recipePackageManagementEnabled: z.boolean(),
        statisticsEnabled: z.boolean(),
        aromaMapEnabled: z.boolean().default(false)
      })
      .strict(),
    revision: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict();
export const featureChangeSchema = z
  .object({
    operationId: z.uuid(),
    expectedRevision: featureStateSchema.shape.revision,
    key: featureKeySchema,
    enabled: z.boolean(),
    confirmCollapse: z.literal(true).optional()
  })
  .strict()
  .refine((value) =>
    isPackageFeature(value.key) && !value.enabled
      ? value.confirmCollapse === true
      : value.confirmCollapse === undefined
  );
export type FeatureKey = z.infer<typeof featureKeySchema>;
export type FeatureState = z.infer<typeof featureStateSchema>;
export type FeatureChange = z.infer<typeof featureChangeSchema>;
