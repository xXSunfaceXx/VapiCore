import { createHash } from "node:crypto";
import type { VapiDB } from "../db";
import type { IngredientPackageInput, IngredientRow, StorageContainerRow } from "../../shared/types";
import type { ImportTemplateIngredientMetadata } from "../../shared/application/import-template";
import type { ExchangePreview } from "../../shared/application/exchange-contract";
import { storagePositionSchema } from "../../shared/application/storage-contract";
import { roundTo } from "../../shared/utils/math";
import { ExchangeError } from "./exchange-error";

const nameKey = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const identity = (token: string, kind: string, key: string) =>
  `${kind}:${createHash("sha256")
    .update(JSON.stringify([token, kind, key]))
    .digest("hex")}`;
type NewContainer = Pick<StorageContainerRow, "id" | "name" | "code" | "color">;

/** Plans only eligible records. No container, quantity or package is written during preview. */
export function planTemplateStorage(
  db: VapiDB,
  candidates: IngredientRow[],
  metadata: ImportTemplateIngredientMetadata[],
  token: string
) {
  const filtered = db.previewIngredientImport(candidates, false, true);
  const managed = db.getPackageManagementStatus().enabled;
  const existing = db.listStorageContainers("insertion");
  const existingIds = new Set(existing.map((row) => row.id));
  const previousRows = new Map(
    db.listIngredientsByIds(filtered.rows.map((row) => row.id)).map((row) => [row.id, row])
  );
  const byName = new Map<string, StorageContainerRow[]>();
  for (const container of existing) {
    const key = nameKey(container.name);
    byName.set(key, [...(byName.get(key) ?? []), container]);
  }
  const reservedCodes = new Set(existing.map((row) => row.code.toUpperCase()));
  let nextCode = 1;
  const reserveCode = (name: string) => {
    const preferred =
      name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 3) || "B";
    if (!reservedCodes.has(preferred)) {
      reservedCodes.add(preferred);
      return preferred;
    }
    while (nextCode < 36 ** 3) {
      const candidate = (nextCode++).toString(36).toUpperCase();
      if (!reservedCodes.has(candidate)) {
        reservedCodes.add(candidate);
        return candidate;
      }
    }
    throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
  };
  const locations = new Map<string, ImportTemplateIngredientMetadata>();
  for (const entry of metadata) {
    const candidate = candidates[entry.rowIndex];
    if (!candidate) throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
    const previous = locations.get(candidate.id);
    if (
      previous &&
      (nameKey(previous.containerName ?? "") !== nameKey(entry.containerName ?? "") ||
        (previous.position ?? null) !== (entry.position ?? null))
    )
      throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
    locations.set(candidate.id, entry);
  }
  const containers = new Map<string, NewContainer>();
  const storagePlan = new Map<string, NonNullable<ExchangePreview["storagePlan"]>[number]>();
  const packages: { ingredientId: string; package: IngredientPackageInput }[] = [];
  const rows = filtered.rows.map((row) => {
    const previous = previousRows.get(row.id);
    const supplied = locations.get(row.id);
    const requestedName = supplied?.containerName?.trim().replace(/\s+/g, " ") || null;
    const position = storagePositionSchema.safeParse(supplied?.position || null);
    if (!position.success || (!requestedName && position.data))
      throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
    if (managed && previous && ((previous.stock_ml ?? 0) > 0 || db.listIngredientPackages(row.id).length > 0))
      throw new ExchangeError("EXCHANGE_TEMPLATE_PACKAGES_EXIST");
    let containerId = row.storage_container_id ?? null;
    let storagePosition = row.storage_position ?? null;
    // A promoted recipe reference may already carry a private assignment, which remains authoritative.
    if (requestedName && !containerId) {
      if (requestedName.length > 24) throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
      const key = nameKey(requestedName);
      const matches = byName.get(key) ?? [];
      if (matches.length > 1) throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_AMBIGUOUS");
      let container: NewContainer | undefined = matches[0] ?? containers.get(key);
      if (!container) {
        if (existing.length + containers.size >= 10_000)
          throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
        container = {
          id: identity(token, "storage", key),
          name: requestedName,
          code: reserveCode(requestedName),
          color: "#5B8DEF"
        };
        if (existingIds.has(container.id)) throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
        containers.set(key, container);
      }
      containerId = container.id;
      storagePosition = position.data;
      const summary = storagePlan.get(key);
      if (summary) summary.ingredientCount++;
      else
        storagePlan.set(key, {
          name: container.name,
          code: container.code,
          status: matches.length ? "existing" : "new",
          ingredientCount: 1
        });
    }
    const quantity = roundTo(row.stock_ml ?? 0, 6);
    if (managed) {
      if (containerId && quantity <= 0) throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_STOCK_REQUIRED");
      if ((row.stock_ml ?? 0) > 0 && (quantity <= 0 || quantity > 1_000_000))
        throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
      if (quantity > 0)
        packages.push({
          ingredientId: row.id,
          package: {
            id: identity(token, "package", row.id),
            label: "",
            capacity_ml: quantity,
            remaining_ml: quantity,
            storage_container_id: containerId,
            storage_position: storagePosition
          }
        });
    }
    return { ...row, storage_container_id: containerId, storage_position: storagePosition };
  });
  return {
    rows,
    filtered,
    managed,
    containers: [...containers.values()],
    storagePlan: [...storagePlan.values()],
    packages
  };
}

/** Called inside the exchange mutation transaction, including its idempotency receipt. */
export function applyTemplateStorage(db: VapiDB, plan: ReturnType<typeof planTemplateStorage>) {
  for (const container of plan.containers) db.upsertStorageContainer(container);
  const result = db.importIngredientRows(plan.rows, plan.managed, true);
  if (result.imported !== plan.rows.length) throw new ExchangeError("EXCHANGE_TEMPLATE_STORAGE_INVALID");
  for (const entry of plan.packages) {
    const current = db.getIngredient(entry.ingredientId);
    if (!current || db.listIngredientPackages(entry.ingredientId).length)
      throw new ExchangeError("EXCHANGE_TEMPLATE_PACKAGES_EXIST");
    db.replaceIngredientPackages(entry.ingredientId, current.package_inventory_revision ?? 0, [
      entry.package
    ]);
  }
  return {
    imported: result.imported,
    skippedExisting: plan.filtered.skippedExisting,
    skippedDuplicateInBatch: plan.filtered.skippedDuplicateInBatch,
    excludedStockCount: 0,
    excludedStockMl: 0
  };
}
