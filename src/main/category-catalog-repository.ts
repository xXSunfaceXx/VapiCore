import type Database from "./sqlite-driver";
import {
  CATEGORY_CATALOG_STATE_KEY,
  applyCategoryCommand,
  categoryCatalogSchema,
  categoryCommandSchema,
  categoryRecordSchema,
  defaultCategoryRecords,
  withCurrentDefaultCategoryIcons,
  type CategoryCatalog,
  type CategoryCommand
} from "../shared/category-catalog";
import { encodeUserError } from "../shared/user-error";
import type { VapiDB } from "./db";

export class CategoryCatalogRepository {
  constructor(
    private readonly db: Database.Database,
    private readonly state: Pick<VapiDB, "getAppState" | "setAppState" | "getCategoryCatalog">
  ) {}

  getCategoryCatalog(): CategoryCatalog {
    const stored = this.state.getAppState(CATEGORY_CATALOG_STATE_KEY);
    if (stored !== null)
      return withCurrentDefaultCategoryIcons(categoryCatalogSchema.parse(JSON.parse(stored)));
    const preferences = JSON.parse(this.state.getAppState("app_preferences_v1") ?? "{}") as Record<
      string,
      unknown
    >;
    const legacyRaw = preferences["vapi-categories-v1"];
    const entries = new Map(defaultCategoryRecords().map((entry) => [entry.id, entry]));
    if (typeof legacyRaw === "string") {
      const legacy: unknown = JSON.parse(legacyRaw);
      if (Array.isArray(legacy)) {
        for (const entry of legacy) {
          const parsed = categoryRecordSchema.safeParse(entry);
          if (parsed.success) entries.set(parsed.data.id, parsed.data);
        }
      }
    }
    return withCurrentDefaultCategoryIcons(
      categoryCatalogSchema.parse({ revision: 0, entries: Array.from(entries.values()) })
    );
  }

  validateBulkCategories(categoriesCsv: string | null) {
    const available = new Set(this.state.getCategoryCatalog().entries.map((entry) => entry.id));
    const selected = (categoriesCsv ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (selected.some((id) => !available.has(id))) {
      throw new Error(encodeUserError({ code: "CATEGORY_SELECTION_STALE" }));
    }
  }

  changeCategoryCatalog(input: CategoryCommand): CategoryCatalog {
    const command = categoryCommandSchema.parse(input);
    return this.db
      .transaction(() => {
        const current = this.state.getCategoryCatalog();
        if (command.kind === "reset" && command.expectedRevision !== current.revision) {
          throw new Error("Categories changed. Review the current catalog before resetting it.");
        }
        const next = categoryCatalogSchema.parse({
          revision: current.revision + 1,
          entries: applyCategoryCommand(current.entries, command)
        });
        const retained = new Set(next.entries.map((entry) => entry.id));
        const removed = new Set(
          current.entries.filter((entry) => !retained.has(entry.id)).map((entry) => entry.id)
        );
        const filterCsv = (csv: string | null) =>
          csv
            ?.split(",")
            .filter((id) => !removed.has(id.trim()))
            .join(",") || null;
        if (removed.size > 0) {
          const ingredients = this.db
            .prepare("SELECT id, category, categories_csv FROM ingredients")
            .all() as Array<{
            id: string;
            category: string | null;
            categories_csv: string | null;
          }>;
          const updateIngredient = this.db.prepare(
            "UPDATE ingredients SET category = ?, categories_csv = ? WHERE id = ?"
          );
          for (const ingredient of ingredients) {
            const categories = filterCsv(ingredient.categories_csv);
            const category =
              ingredient.category && removed.has(ingredient.category)
                ? (categories?.split(",")[0] ?? null)
                : ingredient.category;
            if (categories !== ingredient.categories_csv || category !== ingredient.category) {
              updateIngredient.run(category, categories, ingredient.id);
            }
          }
          const recipes = this.db
            .prepare("SELECT id, categories_csv FROM recipes WHERE categories_csv IS NOT NULL")
            .all() as Array<{ id: string; categories_csv: string }>;
          const updateRecipe = this.db.prepare(
            "UPDATE recipes SET categories_csv = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          );
          for (const recipe of recipes) {
            const categories = filterCsv(recipe.categories_csv);
            if (categories !== recipe.categories_csv) updateRecipe.run(categories, recipe.id);
          }
          const shoppingRows = this.db
            .prepare("SELECT id, ingredient_snapshot_json FROM shopping_list")
            .all() as Array<{ id: string; ingredient_snapshot_json: string }>;
          const updateSnapshot = this.db.prepare(
            "UPDATE shopping_list SET ingredient_snapshot_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          );
          for (const row of shoppingRows) {
            const snapshot = JSON.parse(row.ingredient_snapshot_json) as Record<string, unknown>;
            if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) continue;
            const categories = filterCsv(
              typeof snapshot.categories_csv === "string" ? snapshot.categories_csv : null
            );
            const category =
              typeof snapshot.category === "string" && removed.has(snapshot.category)
                ? (categories?.split(",")[0] ?? null)
                : snapshot.category;
            if (categories !== (snapshot.categories_csv ?? null) || category !== snapshot.category) {
              updateSnapshot.run(
                JSON.stringify({ ...snapshot, category, categories_csv: categories }),
                row.id
              );
            }
          }
        }
        if (command.kind === "delete" || command.kind === "reset") {
          const preferences = JSON.parse(this.state.getAppState("app_preferences_v1") ?? "{}") as Record<
            string,
            unknown
          >;
          const iconIds = command.kind === "delete" ? [command.id] : current.entries.map((entry) => entry.id);
          for (const id of iconIds) delete preferences[`vapi-category-icon-${id}`];
          this.state.setAppState("app_preferences_v1", JSON.stringify(preferences));
        }
        this.state.setAppState(CATEGORY_CATALOG_STATE_KEY, JSON.stringify(next));
        return next;
      })
      .immediate();
  }
}
