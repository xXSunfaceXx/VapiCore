import { UI_THEME_PREFERENCES } from "../ui-theme";
import { newLayouts } from "./workspace-defaults";
export { defaultWorkspacePreferences } from "./workspace-defaults";
import { APP_UI_LANGUAGE_OPTIONS } from "../language";
import { scalePreferencesSchema } from "./scale-contract";
import { statisticsPreferencesSchema } from "./statistics-contract";
import { categoryIconsSchema } from "./administration-contract";
import { z } from "zod";
import { functionColorsSchema, normalizeStoredFunctionColors } from "./function-colors-contract";
import { listFiltersSchema, libraryPageSizesSchema, listPageSizeSchema } from "./list-state-contract";
import { categoryCatalogSchema } from "../category-schemas";
import { storageContainerRowSchema } from "../contracts/database-records";
import { aromaMapExcludedIdsSchema } from "./aroma-map-contract";

const columnId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{0,63}$/);
const additionalLayoutSchema = z
  .object({
    density: z.enum(["tiny", "small", "medium", "large"]).optional(),
    sizing: z.literal("content").optional(),
    order: z.array(columnId).max(64),
    hidden: z.array(columnId).max(64),
    weights: z.record(columnId, z.number().finite().positive().max(100000)),
    widths: z.record(columnId, z.number().min(28).max(4096)).optional(),
    stretch: z.record(columnId, z.number().min(0).max(1)).optional(),
    sort: z
      .object({ id: columnId, direction: z.union([z.literal(1), z.literal(-1)]) })
      .strict()
      .nullable()
  })
  .strict();
export const workspacePreferencesSchema = z
  .object({
    massUnit: z.enum(["g", "mg"]).optional(),
    massRounding: z.enum(["exact", "up", "down"]).optional(),
    uiScale: scalePreferencesSchema.optional(),
    statistics: statisticsPreferencesSchema.optional(),
    aromaMapExcludedIds: aromaMapExcludedIdsSchema.optional(),
    functionColors: functionColorsSchema.optional(),
    listFilters: listFiltersSchema.optional(),
    libraryPageSizes: libraryPageSizesSchema.optional(),
    catalogLayout: additionalLayoutSchema.optional(),
    catalogPageSize: listPageSizeSchema.optional(),
    shoppingLayout: additionalLayoutSchema.optional(),
    storageLayout: additionalLayoutSchema.optional(),
    baseMixLayout: additionalLayoutSchema.optional(),
    storagePageSize: listPageSizeSchema.optional(),
    shoppingPageSize: listPageSizeSchema.optional(),
    tableLayouts: z
      .record(z.enum(["calculator", "recipes", "premixes", "liquids"]), additionalLayoutSchema)
      .default(newLayouts),
    language: z.enum(APP_UI_LANGUAGE_OPTIONS),
    theme: z.enum(UI_THEME_PREFERENCES),
    density: z.enum(["tiny", "small", "medium", "large"]),
    ingredientLayout: additionalLayoutSchema,
    ingredientPageSize: listPageSizeSchema
  })
  .strict();

export const ingredientContextSchema = z
  .object({
    categories: categoryCatalogSchema,
    categoryIcons: categoryIconsSchema.optional(),
    manufacturers: z.string().array().max(10000).optional(),
    storage: storageContainerRowSchema.array(),
    packageManagementEnabled: z.boolean()
  })
  .strict();

export type WorkspacePreferences = z.infer<typeof workspacePreferencesSchema>;
export type MassUnit = NonNullable<WorkspacePreferences["massUnit"]>;
export type MassRounding = NonNullable<WorkspacePreferences["massRounding"]>;
export type IngredientContext = z.infer<typeof ingredientContextSchema>;

export function readWorkspacePreferences(raw: unknown): WorkspacePreferences {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "functionColors" in raw) {
    return workspacePreferencesSchema.parse({
      ...raw,
      functionColors: normalizeStoredFunctionColors(raw.functionColors)
    });
  }
  return workspacePreferencesSchema.parse(raw);
}
