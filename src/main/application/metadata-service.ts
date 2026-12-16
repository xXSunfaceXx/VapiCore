import { resolveStorageAssignment } from "../../shared/storage-location";
import type { CurrencyCode } from "../../shared/currency";
import { getStorageContext, storageConflict } from "./storage-service";
import type { VapiDB } from "../db";
import { encodeUserError } from "../../shared/user-error";
import {
  metadataSelectionSchema,
  metadataContextSchema,
  metadataCommandSchema
} from "../../shared/application/metadata-contract";

const conflict = () => new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
const categories = (value: string | null | undefined) => [
  ...new Set(
    (value ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
  )
];

export function getMetadataContext(db: VapiDB, input: unknown, currency: CurrencyCode = "EUR") {
  const selection = metadataSelectionSchema.parse(input);
  const recipes =
    selection.group === "ingredients" ? null : new Map(db.listRecipes().map((row) => [row.id, row]));
  const targets = selection.ids.map((id) => {
    if (selection.group === "ingredients") {
      const row = db.getIngredient(id);
      if (!row || row.row_revision === undefined) throw conflict();
      const storage = resolveStorageAssignment(row);
      return {
        id,
        revision: row.row_revision,
        name: row.name,
        manufacturer: row.manufacturer,
        stockMl: row.stock_ml ?? 0,
        storageContainerId: storage.storage_container_id,
        storagePosition: storage.storage_position,
        rating: row.rating,
        categories: categories(row.categories_csv ?? row.category)
      };
    }
    const row = recipes!.get(id);
    if (!row || row.row_revision === undefined || Boolean(row.is_premix) !== (selection.group === "premixes"))
      throw conflict();
    return {
      id,
      revision: row.row_revision,
      name: row.name,
      manufacturer: "",
      storageContainerId: row.storage_container_id ?? null,
      storagePosition: row.storage_position ?? null,
      stockMl: selection.group === "premixes" ? (row.premix_stock_ml ?? 0) : null,
      rating: row.rating,
      categories: categories(row.categories_csv)
    };
  });
  const stockEditable =
    selection.group === "ingredients"
      ? !db.getPackageManagementStatus().enabled
      : selection.group === "premixes" && !db.getRecipePackageManagementStatus().enabled;
  return metadataContextSchema.parse({
    group: selection.group,
    targets,
    currency,
    stockEditable,
    storageEditable: selection.group === "ingredients" || stockEditable,
    storage: getStorageContext(db),
    catalog: db.getCategoryCatalog()
  });
}

export function applyMetadata(db: VapiDB, input: unknown, currency: CurrencyCode = "EUR") {
  const command = metadataCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-metadata", command.operationId, command, () => {
    const selection = { group: command.group, ids: command.targets.map((target) => target.id) };
    const current = getMetadataContext(db, selection, currency);
    if (current.targets.some((target, index) => target.revision !== command.targets[index]!.revision))
      throw conflict();
    if (command.patch.action === "category") {
      const allowed = new Set(current.catalog.entries.map((entry) => entry.id));
      if (
        current.catalog.revision !== command.catalogRevision ||
        command.patch.categories.some((id) => !allowed.has(id))
      )
        throw new Error(encodeUserError({ code: "CATEGORY_SELECTION_STALE" }));
    }
    if (command.patch.action === "stock" && !current.stockEditable) throw new Error("BULK_PACKAGE_MANAGED");
    if (command.patch.action === "price" && command.patch.currency !== current.currency) throw conflict();
    const patch = command.patch;
    if (patch.action === "storage") {
      if (!current.storageEditable) throw new Error("BULK_STORAGE_MANAGED");
      if (Boolean(patch.keepPackagePositions) !== !current.stockEditable) throw conflict();
      if (
        patch.storageRevision !== current.storage.revision ||
        (patch.containerId !== null &&
          !current.storage.containers.some((row) => row.id === patch.containerId))
      )
        throw storageConflict();
    }
    const values =
      patch.action === "storage"
        ? {
            keepPackagePositions: patch.keepPackagePositions,
            storageAssignments: (patch.keepPackagePositions
              ? current.targets.map((row) => ({ id: row.id, position: row.storagePosition }))
              : patch.positions
            ).map(({ id, position }) => ({
              id,
              storageContainerId: patch.containerId,
              storagePosition: patch.containerId ? position : null
            }))
          }
        : patch.action === "stock"
          ? { stockDeltaMl: patch.stockDeltaMl }
          : patch.action === "price"
            ? {
                purchaseCost: patch.purchaseCost,
                purchaseVolumeMl: patch.purchaseVolumeMl,
                costPerMl: patch.purchaseCost / patch.purchaseVolumeMl
              }
            : patch.action === "rating"
              ? { rating: patch.rating }
              : { categoriesCsv: patch.categories.join(",") || null };
    const count =
      command.group === "ingredients"
        ? db.bulkUpdateIngredients({ ids: selection.ids, patch: values })
        : db.bulkUpdateRecipes({ ids: selection.ids, patch: values });
    if (count !== command.targets.length) throw conflict();
    return getMetadataContext(db, selection, currency);
  });
}
