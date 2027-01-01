import { createHash } from "node:crypto";
import type { VapiDB } from "../db";
import {
  packageCommandSchema,
  packageBatchCommandSchema,
  packageContextSchema,
  packageOwnerSchema,
  type PackageEntry,
  type PackageCommand,
  type PackageOwner
} from "../../shared/application/packages-contract";
import { getStorageContext, storageConflict } from "./storage-service";
const values = (row: {
  id: string;
  label: string;
  capacity_ml: number;
  remaining_ml: number;
  storage_container_id: string | null;
  storage_position: string | null;
}): PackageEntry => ({
  id: row.id,
  label: row.label,
  capacity_ml: row.capacity_ml,
  remaining_ml: row.remaining_ml,
  storage_container_id: row.storage_container_id,
  storage_position: row.storage_position
});
function snapshot(db: VapiDB, owner: PackageOwner) {
  if (owner.group === "ingredients") {
    const data = db.getIngredientPackagesSnapshot(owner.id);
    if (!data) throw storageConflict();
    const location =
      data.ingredient.package_storage_locations?.[0] ??
      (data.ingredient.storage_container_id
        ? data.ingredient
        : !data.packages.length && db.getLinkedShoppingLocation(data.ingredient));
    return {
      ...(location &&
        location.storage_container_id && {
          defaultContainerId: location.storage_container_id,
          defaultPosition: location.storage_position ?? null
        }),
      name: data.ingredient.name,
      manufacturer: data.ingredient.manufacturer,
      stockMl: data.ingredient.stock_ml ?? 0,
      revision: data.ingredient.package_inventory_revision ?? 0,
      rowRevision: data.ingredient.row_revision ?? 0,
      enabled: db.getPackageManagementStatus().enabled,
      packages: data.packages.map(values)
    };
  }
  if (owner.group === "premixes") {
    const data = db.getRecipePackagesSnapshot(owner.id);
    if (!data || data.recipe.is_premix !== 1 || data.packages.some((row) => row.inventory_kind !== "primary"))
      throw storageConflict();
    return {
      name: data.recipe.name,
      manufacturer: "",
      stockMl: data.recipe.premix_stock_ml ?? 0,
      revision: data.recipe.package_inventory_revision ?? 0,
      rowRevision: data.recipe.row_revision ?? 0,
      enabled: db.getRecipePackageManagementStatus().enabled,
      packages: data.packages.map(values)
    };
  }
  const data = db.getLiquidSnapshot(owner.id);
  if (!data) throw storageConflict();
  return {
    name: data.liquid.name,
    manufacturer: "",
    stockMl: data.liquid.stock_ml,
    revision: data.liquid.row_revision,
    rowRevision: data.liquid.row_revision,
    enabled: data.package_management_enabled,
    packages: data.packages.map(values)
  };
}
function packageRevision(owner: PackageOwner, data: ReturnType<typeof snapshot>, storage: string) {
  return createHash("sha256")
    .update(JSON.stringify({ owner, ...data, storage }))
    .digest("hex");
}
export function getPackageContext(db: VapiDB, input: unknown) {
  const owner = packageOwnerSchema.parse(input);
  const data = snapshot(db, owner);
  const storage = getStorageContext(db);
  const revision = packageRevision(owner, data, storage.revision);
  const batches = data.packages.length
    ? db.withProductionBatches(owner.group, [owner])[0]?.production_batches
    : undefined;
  const batchCodes = batches?.length
    ? Object.fromEntries(
        owner.group === "liquids"
          ? data.packages.map((row) => [row.id, batches[0]!.code])
          : batches.filter((batch) => batch.package_id).map((batch) => [batch.package_id!, batch.code])
      )
    : undefined;
  return packageContextSchema.parse({
    owner: {
      ...owner,
      name: data.name,
      manufacturer: data.manufacturer,
      stockMl: data.stockMl,
      ...("defaultContainerId" in data && {
        defaultContainerId: data.defaultContainerId,
        defaultPosition: data.defaultPosition
      })
    },
    enabled: data.enabled,
    revision,
    storage,
    ...(batchCodes && Object.keys(batchCodes).length && { batchCodes }),
    packages: data.packages
  });
}
function checkedSnapshot(db: VapiDB, owner: PackageOwner, revision: string, storageRevision: string) {
  const current = snapshot(db, owner);
  if (!current.enabled || packageRevision(owner, current, storageRevision) !== revision)
    throw storageConflict();
  return current;
}

function applyPackageEdits(
  db: VapiDB,
  owner: PackageOwner,
  current: ReturnType<typeof snapshot>,
  containers: ReadonlySet<string>,
  edits: Exclude<PackageCommand["change"], { action: "reorder" }>[]
) {
  const rows = new Map(current.packages.map((entry) => [entry.id, entry]));
  for (const edit of edits) {
    if (edit.action === "delete") {
      if (!rows.delete(edit.id)) throw storageConflict();
    } else {
      const { entry } = edit;
      const exists = rows.has(entry.id);
      if (edit.action === "add" ? exists : !exists) throw storageConflict();
      if (entry.storage_container_id && !containers.has(entry.storage_container_id)) throw storageConflict();
      rows.set(entry.id, entry);
    }
  }
  const packages = [...rows.values()];
  if (owner.group === "ingredients") db.replaceIngredientPackages(owner.id, current.revision, packages);
  else if (owner.group === "premixes")
    db.replaceRecipePackages(
      owner.id,
      current.revision,
      packages.map((row) => ({ ...row, inventory_kind: "primary" }))
    );
  else db.replaceLiquidPackages(owner.id, current.revision, packages);
}
export function changePackage(db: VapiDB, input: unknown) {
  const command = packageCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-package", command.operationId, command, () => {
    const storage = getStorageContext(db);
    const current = checkedSnapshot(db, command.owner, command.revision, storage.revision);
    const change = command.change;
    if (change.action === "reorder") {
      const currentIds = new Set(current.packages.map((entry) => entry.id));
      if (change.ids.length !== currentIds.size || change.ids.some((id) => !currentIds.has(id)))
        throw storageConflict();
      const kind =
        command.owner.group === "ingredients"
          ? "ingredient"
          : command.owner.group === "premixes"
            ? "premix"
            : "liquid";
      db.reorderPackages(kind, command.owner.id, current.revision, change.ids);
    } else
      applyPackageEdits(db, command.owner, current, new Set(storage.containers.map((row) => row.id)), [
        change
      ]);
    return getPackageContext(db, command.owner);
  });
}

export function changePackages(db: VapiDB, input: unknown) {
  const command = packageBatchCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-package", command.operationId, command, () => {
    // All drafts refer to storage occupancy before the first edit in this transaction.
    const storage = getStorageContext(db);
    const containers = new Set(storage.containers.map((row) => row.id));
    for (const target of command.owners) {
      const owner = { group: command.group, id: target.id };
      const current = checkedSnapshot(db, owner, target.revision, storage.revision);
      applyPackageEdits(db, owner, current, containers, target.changes);
    }
    return { saved: command.owners.length };
  });
}
