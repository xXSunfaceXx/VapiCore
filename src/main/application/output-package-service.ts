import type { VapiDB } from "../db";
import {
  outputPackageRequestSchema,
  outputPackageContextSchema,
  type ProductionPackage
} from "../../shared/application/output-package-contract";

export function getOutputPackageContext(db: VapiDB, input: unknown) {
  const { recipeId, inventoryKind } = outputPackageRequestSchema.parse(input);
  const enabled = db.getRecipePackageManagementStatus().enabled;
  const recipe = db.getRecipeWithLines(recipeId)?.recipe;
  if (inventoryKind === "primary" && recipe && !recipe.is_premix) throw new Error("OUTPUT_PACKAGE_CHANGED");
  return outputPackageContextSchema.parse({
    enabled,
    inventoryKind,
    containers: enabled ? db.listStorageContainers() : []
  });
}

export function validateOutputPackage(
  db: VapiDB,
  recipeId: string,
  inventoryKind: "primary" | "finished",
  output: ProductionPackage | null
) {
  const context = getOutputPackageContext(db, { recipeId, inventoryKind });
  if (context.enabled !== Boolean(output) || (output && output.inventory_kind !== inventoryKind))
    throw new Error("OUTPUT_PACKAGE_CHANGED");
  if (!output) return;
  if (
    output.storage_container_id &&
    !context.containers.some((entry) => entry.id === output.storage_container_id)
  )
    throw new Error("OUTPUT_PACKAGE_CHANGED");
}
