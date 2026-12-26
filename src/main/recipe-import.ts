import { randomUUID } from "node:crypto";
import type { VapiDB } from "./db";
import { sumRecipePercents } from "./recipe-percentages";
import type { IngredientRow } from "../shared/types";
import type { RecipeImportCommand } from "../shared/contracts/recipe-import";
import { ingredientWriteRowSchema } from "../shared/contracts/database-records";
import { recipeLineSchema } from "../shared/contracts/recipe-records";
import {
  canonicalFlavorKey,
  createImportedIngredientId,
  indexFlavorIdentities,
  recipeFlavorKey
} from "../shared/flavor-identity";
import { parseAtfIngredientId, atfFlavorSlugFromUrl } from "../shared/atf-identity";
import { buildAtfFlavorUrlFromSlug } from "./atf-flavor-url";

// Keep reading original source receipts. Only new writes mark the decimal aggregation.
export const recipeFileSourceKeys = (fingerprint: string) => ({
  folderKey: "recipe-file-source:v2:" + fingerprint,
  legacyFolderKey: "recipe-folder-source:" + fingerprint
});

export const createRecipeImportContext = (db: VapiDB) => {
  const current = db.listIngredients();
  return {
    identities: indexFlavorIdentities(current.filter((row) => row.kind === "Flavor")),
    usedIds: new Set(current.map((row) => row.id)),
    catalog: db.createAtfCatalogResolver()
  };
};

export const materializeRecipeImport = (
  db: VapiDB,
  command: RecipeImportCommand,
  context = createRecipeImportContext(db)
) => {
  const { identities, usedIds } = context;
  const catalog = context.catalog(command.flavors);
  const resolved = new Map<string, IngredientRow>();
  const percentages = new Map<string, number[]>();
  const newRows = new Map<string, IngredientRow>();
  const wishlist = new Map<string, IngredientRow>();
  const actions = new Map(command.flavorActions?.map((action) => [action.index, action]));
  for (const [index, flavor] of command.flavors.entries()) {
    const manufacturer = flavor.manufacturer.trim() || "Unknown";
    const identityKey = canonicalFlavorKey(flavor.manufacturer, flavor.name);
    const key = recipeFlavorKey(flavor);
    const action = command.flavorActions
      ? actions.get(index)
      : { stash: command.missingMode === "add-to-stash", wishlist: command.missingMode === "wishlist" };
    let ingredient = resolved.get(key) ?? (identityKey ? identities.get(identityKey) : null);
    const alreadyStashed = ingredient?.is_stashed === 1;
    if (!ingredient) {
      const match = catalog[index];
      const catalogId = match ? `atf:${match.flavor_id}` : null;
      const id = catalogId && !usedIds.has(catalogId) ? catalogId : createImportedIngredientId();
      ingredient = ingredientWriteRowSchema.parse({
        id,
        name: flavor.name,
        manufacturer,
        kind: "Flavor",
        carrier: "PG",
        pg_pct: 100,
        vg_pct: 0,
        nic_strength_mg_ml: null,
        density_g_ml: command.flavorDensity,
        user_single_pct: null,
        user_recommended_pct: null,
        user_max_pct: null,
        steep_days: null,
        steep_days_max: null,
        vendor: null,
        purchase_date: null,
        purchase_cost: null,
        purchase_volume_ml: null,
        cost_per_ml: null,
        stock_ml: 0,
        low_stock_threshold_ml: null,
        url: match ? buildAtfFlavorUrlFromSlug(match.slug) : null,
        shop_url: null,
        notes: null,
        rating: 0,
        is_active: action?.stash || action?.wishlist ? 1 : 0,
        is_stashed: action?.stash ? 1 : 0,
        category: null,
        categories_csv: null,
        atf_stats_json: null,
        atf_stats_updated_at: null
      });
      usedIds.add(id);
      newRows.set(ingredient.id, ingredient);
    }
    if (action?.wishlist && !alreadyStashed) wishlist.set(ingredient.id, ingredient);
    if (ingredient.is_stashed !== 1) {
      if (action?.stash) {
        ingredient = { ...ingredient, is_stashed: 1, is_active: 1 };
        newRows.set(ingredient.id, ingredient);
      }
    }
    resolved.set(key, ingredient);
    const previous = percentages.get(ingredient.id);
    if (previous) previous.push(flavor.percent);
    else percentages.set(ingredient.id, [flavor.percent]);
  }
  const lines = Array.from(percentages, ([ingredientId, values], index) =>
    recipeLineSchema.parse({
      recipe_id: command.recipe.id,
      ingredient_id: ingredientId,
      line_no: index + 1,
      percent: sumRecipePercents(values)
    })
  );
  db.upsertIngredients(Array.from(newRows.values()), "recipe:import");
  for (const row of newRows.values()) {
    const key = canonicalFlavorKey(row.manufacturer, row.name);
    // A transaction-local cache must never turn an ambiguous existing identity into a match.
    if (key && identities.get(key) !== null) identities.set(key, row);
  }
  if (wishlist.size) {
    for (const ingredient of wishlist.values()) {
      if (db.findShoppingListItem(ingredient)) continue;
      const timestamp = new Date().toISOString();
      db.upsertShoppingListItems([
        {
          id: `shopping:${randomUUID()}`,
          row_revision: 0,
          name: ingredient.name,
          manufacturer: ingredient.manufacturer,
          linked_ingredient_id: ingredient.id,
          atf_flavor_id: parseAtfIngredientId(ingredient.id),
          atf_slug: atfFlavorSlugFromUrl(ingredient.url) || null,
          shop_url: null,
          stock_ml: 0,
          storage_container_id: null,
          storage_position: null,
          ingredient_snapshot_json: JSON.stringify(ingredient),
          created_at: timestamp,
          updated_at: timestamp
        }
      ]);
    }
  }
  const ingredientsById = new Map(Array.from(resolved.values(), (ingredient) => [ingredient.id, ingredient]));
  return {
    lines,
    recipe: {
      ...command.recipe,
      is_premix: 0,
      allow_nic_premix: 0,
      payload_json: JSON.stringify({
        recipe: {
          name: command.recipe.name,
          steepDays: command.recipe.steep_days,
          notes: command.recipe.notes
        },
        lines: lines.map((line) => {
          const ingredient = ingredientsById.get(line.ingredient_id)!;
          return {
            ingredientId: ingredient.id,
            name: ingredient.name,
            manufacturer: ingredient.manufacturer,
            density_g_ml: ingredient.density_g_ml,
            pgPct: ingredient.pg_pct,
            vgPct: ingredient.vg_pct,
            kind: "Flavor",
            percent: line.percent
          };
        })
      })
    }
  };
};
