import type { CurrencyCode } from "../../shared/currency";
import { createHash } from "node:crypto";
import type { VapiDB } from "../db";
import { parseShoppingIngredientSnapshot, shoppingIdentityMatches } from "../shopping-ingredient";
import { roundTo } from "../../shared/utils/math";
import {
  shoppingIntakeRequestSchema,
  shoppingIntakeContextSchema,
  shoppingIntakeCommandSchema,
  shoppingIntakeResultSchema
} from "../../shared/application/shopping-intake-contract";
import { getStorageContext } from "./storage-service";
import { shoppingLocations } from "./shopping-readout";
const changed = () => new Error("SHOPPING_INTAKE_CHANGED");
export function getShoppingIntakeContext(db: VapiDB, input: unknown, currency: CurrencyCode = "EUR") {
  const { id } = shoppingIntakeRequestSchema.parse(input);
  const row = db.getShoppingListItem(id);
  if (!row) throw new Error("SHOPPING_INTAKE_MISSING");
  const linked = row.linked_ingredient_id ? db.getIngredient(row.linked_ingredient_id) : null;
  let ingredient;
  try {
    ingredient = linked && shoppingIdentityMatches(row, linked) ? linked : db.findShoppingIngredient(row);
  } catch (error) {
    if (error instanceof Error && error.message === "Shopping list: ingredient identity is ambiguous.")
      throw new Error("SHOPPING_INTAKE_AMBIGUOUS");
    throw error;
  }
  const storage = getStorageContext(db);
  const enabled = db.getPackageManagementStatus().enabled;
  const snapshot = parseShoppingIngredientSnapshot(row);
  const location =
    shoppingLocations(row, ingredient?.id === row.linked_ingredient_id ? ingredient : null)[0] ?? row;
  // Booking another selected purchase changes occupancy, even when every box is still the same.
  const boxes = storage.containers.map(({ id, name, code, color, created_at, updated_at }) => [
    id,
    name,
    code,
    color,
    created_at,
    updated_at
  ]);
  const revision = createHash("sha256")
    .update(JSON.stringify({ row, ingredient, enabled, currency, boxes }))
    .digest("hex");
  return shoppingIntakeContextSchema.parse({
    id,
    name: row.name,
    manufacturer: row.manufacturer,
    revision,
    packageManagementEnabled: enabled,
    currency,
    stockMl: ingredient?.stock_ml ?? 0,
    hasIngredient: Boolean(ingredient),
    purchaseCost: snapshot.purchase_cost,
    purchaseVolumeMl: snapshot.purchase_volume_ml,
    storageContainerId: location.storage_container_id ?? null,
    storagePosition: location.storage_container_id ? (location.storage_position ?? null) : null,
    storage
  });
}
export function commitShoppingIntake(db: VapiDB, input: unknown, currency: CurrencyCode = "EUR") {
  const command = shoppingIntakeCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-shopping-intake", command.operationId, command, () => {
    const current = getShoppingIntakeContext(db, { id: command.id }, currency);
    if (
      current.revision !== command.revision ||
      (command.change.mode !== "price" &&
        (command.change.mode === "packages") !== current.packageManagementEnabled)
    )
      throw changed();
    if (command.change.mode === "stock" && command.change.deltaMl < 0 && !current.hasIngredient)
      throw changed();
    if (
      command.change.mode === "packages" &&
      command.change.packages.some(
        (entry) =>
          entry.storage_container_id &&
          !current.storage.containers.some((container) => container.id === entry.storage_container_id)
      )
    )
      throw changed();
    const row = db.getShoppingListItem(command.id)!;
    if (command.purchase) {
      const snapshot = parseShoppingIngredientSnapshot(row);
      db.upsertShoppingListItems([
        {
          ...row,
          ingredient_snapshot_json: JSON.stringify({
            ...snapshot,
            purchase_cost: command.purchase.purchaseCost,
            purchase_volume_ml: command.purchase.purchaseVolumeMl,
            cost_per_ml: roundTo(command.purchase.purchaseCost / command.purchase.purchaseVolumeMl, 6)
          })
        }
      ]);
    }
    if (command.change.mode === "price") {
      const linked = row.linked_ingredient_id ? db.getIngredient(row.linked_ingredient_id) : null;
      const ingredient =
        linked && shoppingIdentityMatches(row, linked) ? linked : db.findShoppingIngredient(row);
      if (ingredient) {
        const purchase = command.purchase!;
        const count = db.bulkUpdateIngredients({
          ids: [ingredient.id],
          patch: {
            purchaseCost: purchase.purchaseCost,
            purchaseVolumeMl: purchase.purchaseVolumeMl,
            costPerMl: purchase.purchaseCost / purchase.purchaseVolumeMl
          }
        });
        if (count !== 1) throw changed();
      }
      return shoppingIntakeResultSchema.parse({
        id: command.id,
        ingredientId: ingredient?.id ?? null,
        stockMl: current.stockMl,
        removed: false,
        packageCount: 0
      });
    }
    const revision = db.getShoppingListItem(command.id)!.row_revision;
    const priceChoice = command.preserveIngredientPrice ? { preserveIngredientPrice: true as const } : {};
    if (command.change.mode === "stock") {
      const result = db.restockShoppingListItem({
        ...priceChoice,
        operationId: command.operationId,
        id: command.id,
        expectedRevision: revision,
        deltaMl: command.change.deltaMl,
        currency
      });
      return shoppingIntakeResultSchema.parse({
        id: command.id,
        ingredientId: result.ingredientId,
        stockMl: result.stockMl,
        removed: command.change.deltaMl > 0,
        packageCount: 0
      });
    }
    const result = db.completeShoppingPackageIntake({
      operationId: command.operationId,
      currency,
      items: [
        {
          shoppingId: command.id,
          expectedRevision: revision,
          packages: command.change.packages,
          ...priceChoice
        }
      ]
    });
    if (result.processedShoppingIds.length !== 1 || result.skippedShoppingIds.length) throw changed();
    const ingredientId = result.ingredientIds[0]!;
    return shoppingIntakeResultSchema.parse({
      id: command.id,
      ingredientId,
      stockMl: db.getIngredient(ingredientId)!.stock_ml ?? 0,
      removed: true,
      packageCount: result.packageCount
    });
  });
}
