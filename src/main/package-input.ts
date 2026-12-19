import type { IngredientPackageInput, RecipePackageInput, RecipePackageOutputTarget } from "../shared/types";
import { roundTo } from "../shared/utils/math";

export const normalizeStorageAssignment = (
  containerIdRaw: string | null | undefined,
  positionRaw: string | null | undefined
) => {
  const containerId = String(containerIdRaw ?? "").trim() || null;
  const position = containerId
    ? String(positionRaw ?? "")
        .trim()
        .toUpperCase() || null
    : null;
  if (containerId && containerId.length > 128) throw new Error("Storage container id is invalid.");
  if (position && (position.length > 6 || !/^[\p{L}\p{N}-]+$/u.test(position))) {
    throw new Error("Storage position is invalid.");
  }
  return { storage_container_id: containerId, storage_position: position };
};

export const normalizePackageInput = (input: IngredientPackageInput): IngredientPackageInput => {
  const id = String(input?.id ?? "").trim();
  const label = String(input?.label ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const capacityMl = roundTo(Number(input?.capacity_ml), 6);
  const remainingMl = roundTo(Number(input?.remaining_ml), 6);
  const storage = normalizeStorageAssignment(input?.storage_container_id, input?.storage_position);
  if (
    !id ||
    id.length > 128 ||
    label.length > 24 ||
    !Number.isFinite(capacityMl) ||
    capacityMl <= 0 ||
    capacityMl > 1_000_000 ||
    !Number.isFinite(remainingMl) ||
    remainingMl < 0 ||
    remainingMl > capacityMl
  ) {
    throw new Error("Ingredient package is invalid.");
  }
  return {
    id,
    label,
    capacity_ml: capacityMl,
    remaining_ml: remainingMl,
    storage_container_id: storage.storage_container_id,
    storage_position: storage.storage_position
  };
};

export const normalizeRecipePackageInput = (input: RecipePackageInput): RecipePackageInput => {
  const normalized = normalizePackageInput(input);
  const inventoryKind = input?.inventory_kind === "finished" ? "finished" : "primary";
  return {
    ...normalized,
    inventory_kind: inventoryKind
  };
};

export const normalizeRecipePackageOutputTarget = (
  input: RecipePackageOutputTarget
): RecipePackageOutputTarget => {
  if (input?.mode !== "new") throw new Error("New recipe package output required.");
  const mode = "new";
  const inventoryKind = input?.inventory_kind === "finished" ? "finished" : "primary";
  const packageId = String(input?.package_id ?? "").trim();
  const amountMl = roundTo(Number(input?.amount_ml), 6);
  const expectedRemainingMl =
    input?.expected_remaining_ml === null || input?.expected_remaining_ml === undefined
      ? null
      : roundTo(Number(input.expected_remaining_ml), 6);
  const capacityMl =
    input?.capacity_ml === null || input?.capacity_ml === undefined
      ? null
      : roundTo(Number(input.capacity_ml), 6);
  const label = String(input?.label ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const storage = normalizeStorageAssignment(input?.storage_container_id, input?.storage_position);
  if (
    !packageId ||
    packageId.length > 128 ||
    label.length > 24 ||
    !Number.isFinite(amountMl) ||
    amountMl <= 0 ||
    amountMl > 1_000_000
  ) {
    throw new Error("Recipe package output is invalid.");
  }
  if (expectedRemainingMl !== null || !Number.isFinite(capacityMl) || Number(capacityMl) < amountMl) {
    throw new Error("New recipe package output is invalid.");
  }
  return {
    mode,
    inventory_kind: inventoryKind,
    package_id: packageId,
    amount_ml: amountMl,
    expected_remaining_ml: null,
    label,
    capacity_ml: Number(capacityMl),
    storage_container_id: storage.storage_container_id,
    storage_position: storage.storage_position
  };
};
