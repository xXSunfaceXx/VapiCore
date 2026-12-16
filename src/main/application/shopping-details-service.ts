import type { CurrencyCode } from "../../shared/currency";
import { shoppingPrice, shoppingStock } from "./shopping-readout";
import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import { parseShoppingIngredientSnapshot, shoppingIdentityMatches } from "../shopping-ingredient";
import { resolveStorageAssignment } from "../../shared/storage-location";
import { encodeUserError } from "../../shared/user-error";
import {
  shoppingDetailsRequestSchema,
  shoppingDetailsContextSchema,
  shoppingDetailsCommandSchema
} from "../../shared/application/shopping-details-contract";
import { getStorageContext } from "./storage-service";
const conflict = () => new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
export function getShoppingDetails(db: VapiDB, input: unknown, currency: CurrencyCode = "EUR") {
  const { id } = shoppingDetailsRequestSchema.parse(input);
  const row = db.getShoppingListItem(id);
  if (!row) throw conflict();
  const snapshot = parseShoppingIngredientSnapshot(row);
  const storage = getStorageContext(db);
  const linked = row.linked_ingredient_id ? db.getIngredient(row.linked_ingredient_id) : null;
  const storageEditable = !db.getPackageManagementStatus().enabled;
  const location = !storageEditable && linked ? resolveStorageAssignment(linked) : row;
  return shoppingDetailsContextSchema.parse({
    id,
    revision: createHash("sha256")
      .update(JSON.stringify({ row, linked, storageEditable, storage: storage.revision, currency }))
      .digest("hex"),
    name: row.name,
    manufacturer: row.manufacturer,
    shopUrl: row.shop_url,
    purchaseCost: snapshot.purchase_cost,
    purchaseVolumeMl: snapshot.purchase_volume_ml,
    costPerMl: shoppingPrice(snapshot),
    storageEditable,
    storageContainerId: location.storage_container_id ?? null,
    storagePosition: location.storage_position ?? null,
    stockMl: shoppingStock(row, linked),
    currency,
    storage
  });
}
export function saveShoppingDetails(db: VapiDB, input: unknown, currency: CurrencyCode = "EUR") {
  const command = shoppingDetailsCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-shopping-details", command.operationId, command, () => {
    const context = getShoppingDetails(db, { id: command.id }, currency);
    if (context.revision !== command.revision) throw conflict();
    const current = db.getShoppingListItem(command.id)!;
    const snapshot = parseShoppingIngredientSnapshot(current);
    const patch = command.patch;
    if (!context.storageEditable && ("storageContainerId" in patch || "storagePosition" in patch))
      throw conflict();
    const name = patch.name ?? current.name;
    const manufacturer = patch.manufacturer ?? current.manufacturer;
    const identity = { name, manufacturer };
    const changed = !shoppingIdentityMatches(current, identity);
    const duplicate = db.findShoppingListItem(identity);
    if (duplicate && duplicate.id !== current.id)
      throw new Error(encodeUserError({ code: "SHOPPING_DUPLICATE" }));
    const previousLink = current.linked_ingredient_id ? db.getIngredient(current.linked_ingredient_id) : null;
    const findIngredient = () => {
      try {
        return db.findShoppingIngredient(identity);
      } catch (error) {
        if (error instanceof Error && error.message === "Shopping list: ingredient identity is ambiguous.")
          throw conflict();
        throw error;
      }
    };
    const linked =
      previousLink && shoppingIdentityMatches(identity, previousLink) ? previousLink : findIngredient();
    const seed = changed
      ? (linked ?? {
          ...snapshot,
          id: "ing:" + randomUUID(),
          url: null,
          atf_stats_json: null,
          atf_stats_updated_at: null
        })
      : snapshot;
    const stock = changed ? (linked?.stock_ml ?? 0) : current.stock_ml;
    const shop = patch.shopUrl === undefined ? current.shop_url : patch.shopUrl;
    const container =
      !context.storageEditable && linked
        ? (linked.storage_container_id ?? null)
        : patch.storageContainerId === undefined
          ? (current.storage_container_id ?? null)
          : patch.storageContainerId;
    const position = container
      ? !context.storageEditable && linked
        ? (linked.storage_position ?? null)
        : patch.storagePosition === undefined
          ? (current.storage_position ?? null)
          : patch.storagePosition
      : null;
    if (patch.storagePosition && !container) throw conflict();
    if (container && !context.storage.containers.some((entry) => entry.id === container)) throw conflict();
    db.upsertShoppingListItems(
      [
        {
          ...current,
          name,
          manufacturer,
          linked_ingredient_id: linked?.id ?? null,
          atf_flavor_id: changed ? null : current.atf_flavor_id,
          atf_slug: changed ? null : current.atf_slug,
          shop_url: shop,
          stock_ml: stock,
          storage_container_id: container,
          storage_position: position,
          updated_at: new Date().toISOString(),
          ingredient_snapshot_json: JSON.stringify({
            ...seed,
            name,
            manufacturer,
            stock_ml: stock,
            shop_url: shop,
            storage_container_id: container,
            storage_position: position,
            purchase_cost: patch.purchaseCost === undefined ? snapshot.purchase_cost : patch.purchaseCost,
            purchase_volume_ml:
              patch.purchaseVolumeMl === undefined ? snapshot.purchase_volume_ml : patch.purchaseVolumeMl,
            cost_per_ml: patch.costPerMl === undefined ? snapshot.cost_per_ml : patch.costPerMl
          })
        }
      ],
      true
    );
    return getShoppingDetails(db, { id: command.id }, currency);
  });
}
