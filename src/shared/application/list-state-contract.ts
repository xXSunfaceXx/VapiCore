import { z } from "zod";
import { categoryRecordSchema } from "../category-schemas";

export const listPageSizeOptions = [50, 100, 200, 500] as const;
export type ListPageSize = (typeof listPageSizeOptions)[number];
export const listPageSizeSchema = z.union(listPageSizeOptions.map((size) => z.literal(size)));

export const ratingFilterSchema = z.enum(["", "zero", "1", "2", "3", "4", "5"]);
const query = z.string().max(500);
const storage = z.string().max(256);
const categories = z.array(categoryRecordSchema.shape.id).max(512).optional();
const ingredientFilters = z
  .object({
    query,
    kind: z.enum(["", "Flavor", "Nicotine", "Other", "PG", "VG"]),
    manufacturer: z.string().max(256),
    categories,
    rating: ratingFilterSchema,
    storage
  })
  .strict();
const libraryFilters = z
  .object({
    query,
    category: z.union([z.literal(""), categoryRecordSchema.shape.id]).optional(),
    categories,
    rating: ratingFilterSchema,
    tag: z.string().max(500),
    storage,
    status: z.enum(["", "stock", "ready", "steeping"])
  })
  .strict();
export const shoppingStockFilterSchema = z.enum(["", "empty", "low", "available"]);
export type ShoppingStockFilter = z.infer<typeof shoppingStockFilterSchema>;
export const listFiltersSchema = z
  .object({
    ingredients: ingredientFilters.optional(),
    recipes: libraryFilters.optional(),
    premixes: libraryFilters.optional(),
    liquids: libraryFilters.optional(),
    storage: z.object({ query }).strict().optional(),
    shopping: z
      .object({
        query,
        manufacturer: z.string().max(256).optional(),
        stock: shoppingStockFilterSchema.optional(),
        storage: storage.optional()
      })
      .strict()
      .optional()
  })
  .strict();
export const libraryPageSizesSchema = z
  .object({
    recipes: listPageSizeSchema.optional(),
    premixes: listPageSizeSchema.optional(),
    liquids: listPageSizeSchema.optional()
  })
  .strict();
export type RatingFilterValue = z.infer<typeof ratingFilterSchema>;
export type ListFilters = Required<z.infer<typeof listFiltersSchema>>;
export type ListGroup = keyof ListFilters;
export const defaultListFilters: ListFilters = {
  ingredients: { query: "", kind: "", manufacturer: "", rating: "", storage: "" },
  recipes: { query: "", category: "", rating: "", tag: "", storage: "", status: "" },
  premixes: { query: "", category: "", rating: "", tag: "", storage: "", status: "" },
  liquids: { query: "", category: "", rating: "", tag: "", storage: "", status: "" },
  storage: { query: "" },
  shopping: { query: "", manufacturer: "", stock: "", storage: "" }
};
