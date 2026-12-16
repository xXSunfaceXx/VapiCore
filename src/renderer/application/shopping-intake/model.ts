import {
  shoppingIntakeCommandSchema,
  type ShoppingIntakeContext
} from "../../../shared/application/shopping-intake-contract";
import { packageValues, type PackageDraft } from "../packages/model";
import { parseBulkDecimal, toMetadataPatch } from "../metadata/model";
export type IntakeDraft = {
  delta: string;
  priceEnabled: boolean;
  cost: string;
  volume: string;
  rows: PackageDraft[];
};
export const newIntakeDraft = (context: ShoppingIntakeContext): IntakeDraft => ({
  delta: "",
  priceEnabled: false,
  cost: context.purchaseCost === null ? "" : String(context.purchaseCost),
  volume: context.purchaseVolumeMl === null ? "" : String(context.purchaseVolumeMl),
  rows: []
});
export function prepareIntake(
  draft: IntakeDraft,
  context: ShoppingIntakeContext,
  operationId = "00000000-0000-4000-8000-000000000000"
) {
  const hasPrice = draft.priceEnabled && draft.cost.trim() !== "";
  const price = hasPrice
    ? toMetadataPatch(
        { action: "price", purchaseCost: draft.cost, purchaseVolumeMl: draft.volume },
        context.currency
      )
    : null;
  if (hasPrice && price?.action !== "price") return null;
  const rows = draft.rows.map(packageValues);
  if (context.packageManagementEnabled && rows.some((result) => !result.success)) return null;
  const delta = parseBulkDecimal(draft.delta);
  if (!context.packageManagementEnabled && delta !== null && delta < 0 && !context.hasIngredient) return null;
  if (
    context.packageManagementEnabled &&
    draft.rows.some(
      (row) =>
        row.storage_container_id &&
        !context.storage.containers.some((container) => container.id === row.storage_container_id)
    )
  )
    return null;
  const command = shoppingIntakeCommandSchema.safeParse({
    operationId,
    id: context.id,
    revision: context.revision,
    ...(draft.priceEnabled && !hasPrice && { preserveIngredientPrice: true }),
    purchase:
      price?.action === "price"
        ? { purchaseCost: price.purchaseCost, purchaseVolumeMl: price.purchaseVolumeMl }
        : null,
    change:
      price && (context.packageManagementEnabled ? rows.length === 0 : !draft.delta.trim())
        ? { mode: "price" }
        : context.packageManagementEnabled
          ? { mode: "packages", packages: rows.map((result) => result.data) }
          : { mode: "stock", deltaMl: delta }
  });
  return command.success ? command.data : null;
}
