import { z } from "zod";
import { qrFaultSchema } from "./recipe-qr-contract";
import { recipeInputFailureSchema, recipeInputFaultSchema } from "./recipe-input-contract";
const id = z.string().trim().min(1).max(260);
const count = z.number().int().min(0).max(50000);
export const exchangeKindSchema = z.enum([
  "recipe-file",
  "stash-atf",
  "stash-elr",
  "stash-vcc",
  "recipe-template",
  "stash-template"
]);
export const isRecipeExchangeKind = (kind: ExchangeKind | undefined) =>
  kind === "recipe-file" || kind === "recipe-template";
export const saveImportTemplateSchema = z
  .object({
    kind: z.enum(["ingredients", "recipes"]),
    language: z.enum(["de", "en", "fr", "es"])
  })
  .strict();
export const exchangeFaultSchema = z.enum([
  ...recipeInputFaultSchema.options,
  ...qrFaultSchema.options,
  "EXCHANGE_UNAVAILABLE",
  "EXCHANGE_BUSY",
  "EXCHANGE_EXPIRED",
  "EXCHANGE_FILE_INVALID",
  "EXCHANGE_FILE_TOO_LARGE",
  "EXCHANGE_FORMAT_INVALID",
  "EXCHANGE_TEMPLATE_COLUMNS_INVALID",
  "EXCHANGE_TEMPLATE_VALUES_INVALID",
  "EXCHANGE_TEMPLATE_STORAGE_AMBIGUOUS",
  "EXCHANGE_TEMPLATE_STORAGE_INVALID",
  "EXCHANGE_TEMPLATE_PACKAGES_EXIST",
  "EXCHANGE_TEMPLATE_STORAGE_STOCK_REQUIRED",
  "EXCHANGE_WRONG_KIND",
  "EXCHANGE_EMPTY",
  "EXCHANGE_STOCK_CONFIRM",
  "EXCHANGE_EXPORT_FAILED",
  "SHOP_LINK_INVALID",
  "SHOP_LINK_FAILED",
  "INGREDIENT_LINK_INVALID",
  "INGREDIENT_LINK_FAILED"
]);
export const pickExchangeSchema = z
  .object({ kind: z.union([z.literal("auto"), exchangeKindSchema]) })
  .strict();
export const exchangeTokenSchema = z.object({ token: z.uuid() }).strict();
export const exchangePreviewSchema = z
  .object({
    token: z.uuid(),
    kind: exchangeKindSchema,
    filename: z.string().max(512),
    skippedCategoryNames: z.string().trim().min(1).max(64).array().max(512).optional(),
    skippedStorageLocation: z.boolean().optional(),
    ignoredColumns: z.string().max(512).array().max(256).optional(),
    storagePlan: z
      .object({
        name: z.string().min(1).max(24),
        code: z.string().regex(/^[A-Z0-9]{1,3}$/),
        status: z.enum(["existing", "new"]),
        ingredientCount: count
      })
      .strict()
      .array()
      .max(10000)
      .optional(),
    templatePackageCount: count.optional(),
    source: z.enum(["atf-url", "elr-text", "qr-image"]).optional(),
    failures: recipeInputFailureSchema.array().max(100).optional(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    total: count,
    invalid: count,
    eligible: count,
    skippedExisting: count,
    duplicates: count,
    matchedAtf: count,
    unresolved: count,
    stockConfirmation: z.boolean(),
    stockCount: count,
    stockMl: z.number().finite().nonnegative(),
    existingNames: z.string().array().max(50000),
    recipeFlavors: z
      .object({
        id: z.string().regex(/^[a-f0-9]{64}$/),
        manufacturer: z.string().max(256),
        name: z.string().max(512),
        recipes: z.number().int().min(0).max(4999).array().max(5000)
      })
      .strict()
      .array()
      .max(50000)
      .optional(),
    recipes: z
      .object({
        index: z.number().int().nonnegative(),
        name: z.string().max(512),
        flavors: count,
        steepDays: z.number().int().nonnegative().nullable()
      })
      .strict()
      .array()
      .max(5000)
  })
  .strict();
export const exchangeChoiceSchema = z
  .object({
    token: z.uuid(),
    filename: z.string().max(512),
    candidates: exchangeKindSchema
      .array()
      .min(2)
      .max(4)
      .refine((kinds) => new Set(kinds).size === kinds.length)
  })
  .strict();
export const exchangeSelectionSchema = z.union([exchangePreviewSchema, exchangeChoiceSchema]);
export const resolveExchangeSchema = z.object({ token: z.uuid(), kind: exchangeKindSchema }).strict();
export type ExchangeChoice = z.infer<typeof exchangeChoiceSchema>;
export type ExchangeSelection = z.infer<typeof exchangeSelectionSchema>;
export const commitExchangeSchema = z
  .object({
    token: z.uuid(),
    operationId: z.uuid(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    excludeStock: z.boolean(),
    missingMode: z.enum(["recipe-only", "wishlist", "add-to-stash"]),
    flavorSelection: z
      .object({
        addToStash: z.boolean(),
        addToWishlist: z.boolean(),
        ids: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .array()
          .max(50000)
          .refine((ids) => new Set(ids).size === ids.length)
      })
      .strict()
      .optional(),
    recipes: z
      .object({ index: z.number().int().min(0).max(4999), name: z.string().trim().min(1).max(512) })
      .strict()
      .array()
      .max(5000)
  })
  .strict()
  .refine((value) => new Set(value.recipes.map((row) => row.index)).size === value.recipes.length)
  .refine((value) => !value.flavorSelection || value.missingMode === "recipe-only");
export const exchangeResultSchema = z
  .object({
    imported: count,
    skipped: count,
    excludedStockCount: count,
    excludedStockMl: z.number().finite().nonnegative()
  })
  .strict();
export const exchangeExportSchema = z
  .object({
    group: z.enum(["ingredients", "recipes", "premixes"]),
    ids: id.array().min(1).max(5000).nullable(),
    format: z.enum(["atf-json", "atf-csv", "atf-pair", "vapicore-recipe"]),
    includeStock: z.boolean(),
    includeCosts: z.boolean(),
    includeNotes: z.boolean().optional()
  })
  .strict()
  .refine((value) =>
    value.group === "ingredients"
      ? value.format !== "vapicore-recipe"
      : !value.includeStock && !value.includeCosts && !value.includeNotes
  )
  .refine((value) => value.group !== "premixes" || value.format === "vapicore-recipe");
export const exchangeExportResultSchema = z
  .object({ exported: count, skipped: count, unresolved: count })
  .strict();
export const savedLinkSchema = z.object({ id, revision: z.number().int().nonnegative() }).strict();
export type ExchangeKind = z.infer<typeof exchangeKindSchema>;
export type ExchangePreview = z.infer<typeof exchangePreviewSchema>;
export type ExchangeCommand = z.infer<typeof commitExchangeSchema>;
export type ExchangeResult = z.infer<typeof exchangeResultSchema>;
export type ExchangeExport = z.infer<typeof exchangeExportSchema>;
