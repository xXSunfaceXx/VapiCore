import { parseShoppingIngredientSnapshot, resolveShoppingIngredient } from "../shopping-ingredient";
import { shoppingLocations, shoppingPrice, shoppingStock } from "./shopping-readout";
import { shoppingOwnership } from "../../shared/application/row-signals";
import { randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import type { ShoppingListRow } from "../../shared/types";
import { canonicalFlavorKey } from "../../shared/flavor-identity";
import { resolveStorageAssignment } from "../../shared/storage-location";
import { encodeUserError } from "../../shared/user-error";
import {
  listActionCommandSchema,
  listActionResultSchema,
  shoppingSummarySchema
} from "../../shared/application/list-actions-contract";

const conflict = () => new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
export class ListActionError extends Error {
  constructor(readonly code: "INVALID_INPUT" | "BULK_PACKAGE_MANAGED") {
    super(code);
  }
}
export const listShopping = (db: VapiDB) => {
  const ingredients = db.listIngredients();
  const linked = new Map(ingredients.map((row) => [row.id, row]));
  const owned = shoppingOwnership(ingredients);
  return db.listShoppingList().map((row) =>
    shoppingSummarySchema.parse({
      id: row.id,
      name: row.name,
      manufacturer: row.manufacturer,
      cost_per_ml: shoppingPrice(parseShoppingIngredientSnapshot(row)),
      stock_ml: shoppingStock(row, linked.get(row.linked_ingredient_id ?? "")),
      storage_locations: shoppingLocations(row, linked.get(row.linked_ingredient_id ?? "")),
      shop_url: row.shop_url,
      row_revision: row.row_revision,
      has_shop_url: Boolean(row.shop_url?.trim()),
      owned: owned(row)
    })
  );
};
export function applyListAction(db: VapiDB, input: unknown) {
  const command = listActionCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-list-action", command.operationId, command, () => {
    const ids = command.targets.map((row) => row.id);
    if (command.group === "ingredients") {
      for (const target of command.targets) {
        const row = db.getIngredient(target.id);
        if (!row || row.row_revision !== target.revision) throw conflict();
      }
    } else if (command.group === "liquids") {
      for (const target of command.targets) {
        if (db.getLiquidSnapshot(target.id)?.liquid.row_revision !== target.revision) throw conflict();
      }
    } else if (command.group === "shopping") {
      const shopping = new Map(db.listShoppingList().map((row) => [row.id, row]));
      for (const target of command.targets) {
        if (shopping.get(target.id)?.row_revision !== target.revision) throw conflict();
      }
    } else {
      const recipes = new Map(db.listRecipes().map((row) => [row.id, row]));
      for (const target of command.targets) {
        const row = recipes.get(target.id);
        if (
          !row ||
          row.row_revision !== target.revision ||
          Boolean(row.is_premix) !== (command.group === "premixes")
        )
          throw conflict();
      }
    }
    let changed = 0;
    let matched: number | undefined;
    if (command.action === "delete") {
      changed =
        command.group === "ingredients"
          ? db.deleteIngredients(ids)
          : command.group === "liquids"
            ? db.deleteLiquids(command.targets.map((row) => ({ id: row.id, expectedRevision: row.revision })))
            : command.group === "shopping"
              ? ids.reduce((total, id) => total + db.deleteShoppingListItem(id), 0)
              : db.deleteRecipes(ids);
      if (changed !== ids.length) throw conflict();
    } else if (command.action === "ingredients") {
      for (const id of ids) {
        const row = db.getShoppingListItem(id)!;
        let resolved;
        try {
          resolved = resolveShoppingIngredient(db, row);
        } catch (error) {
          if (error instanceof Error && error.message === "Shopping list: ingredient identity is ambiguous.")
            throw conflict();
          throw error;
        }
        // Adoption is not a purchase. Existing stock, prices, packages and personal metadata stay intact.
        const ingredient = resolved.existing ?? { ...resolved.ingredient, stock_ml: 0 };
        if (!resolved.existing || ingredient.is_stashed !== 1 || ingredient.is_active !== 1) {
          db.upsertIngredients([{ ...ingredient, is_stashed: 1, is_active: 1 }]);
          changed++;
        }
        if (row.linked_ingredient_id !== ingredient.id) {
          db.upsertShoppingListItems(
            [{ ...row, linked_ingredient_id: ingredient.id }],
            resolved.createdIngredient
          );
        }
      }
    } else if (command.action === "empty-stock") {
      if (db.getRecipePackageManagementStatus().enabled) throw new ListActionError("BULK_PACKAGE_MANAGED");
      const detail = db.getRecipeWithLines(ids[0]!);
      if (!detail || Number(detail.recipe.is_premix) !== 1) throw conflict();
      db.saveRecipe(
        {
          ...detail.recipe,
          premix_track_inventory: 1,
          premix_stock_ml: 0,
          premix_stock_unit: "physical-ml",
          steep_alarm_enabled: 0,
          steep_mixed_at: null
        },
        detail.lines
      );
      changed = 1;
    } else {
      let ingredientIds = ids;
      if (command.action === "recipe-shopping") {
        const detail = db.getRecipeWithLines(ids[0]!);
        if (!detail) throw conflict();
        ingredientIds = [...new Set(detail.lines.map((line) => line.ingredient_id).filter(Boolean))].filter(
          (id) => db.getIngredient(id)?.kind === "Flavor"
        );
        if (ingredientIds.length > 5000) throw new ListActionError("INVALID_INPUT");
        matched = ingredientIds.length;
      }
      const existing = db.listShoppingList();
      const linked = new Set(existing.map((row) => row.linked_ingredient_id).filter(Boolean));
      const known = new Set(
        existing.map((row) => canonicalFlavorKey(row.manufacturer, row.name)).filter(Boolean)
      );
      const additions: ShoppingListRow[] = [];
      for (const id of ingredientIds) {
        const ingredient = db.getIngredient(id)!;
        const key = canonicalFlavorKey(ingredient.manufacturer, ingredient.name);
        if (linked.has(id) || (key && known.has(key))) continue;
        const location = resolveStorageAssignment(ingredient);
        const now = new Date().toISOString();
        additions.push({
          id: "shopping:" + randomUUID(),
          row_revision: 0,
          name: ingredient.name.trim(),
          manufacturer: ingredient.manufacturer.trim(),
          linked_ingredient_id: ingredient.id,
          atf_flavor_id: null,
          atf_slug: null,
          shop_url: ingredient.shop_url,
          stock_ml: ingredient.stock_ml,
          storage_container_id: location.storage_container_id ?? null,
          storage_position: location.storage_position ?? null,
          ingredient_snapshot_json: JSON.stringify({
            ...ingredient,
            is_active: 1,
            is_stashed: 1,
            storage_container_id: location.storage_container_id ?? null,
            storage_position: location.storage_position ?? null
          }),
          created_at: now,
          updated_at: now
        });
        linked.add(id);
        if (key) known.add(key);
      }
      db.upsertShoppingListItems(additions, true);
      changed = additions.length;
    }
    return listActionResultSchema.parse({
      action: command.action,
      selected: ids.length,
      changed,
      ...(matched === undefined ? {} : { matched })
    });
  });
}
