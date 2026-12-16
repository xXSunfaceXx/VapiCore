import {
  shoppingDetailsPatchSchema,
  type ShoppingDetailsPatch,
  type ShoppingDetailsContext
} from "../../../shared/application/shopping-details-contract";
import { parseBulkDecimal } from "../metadata/model";
import { roundTo } from "../../../shared/utils/math";
export const shoppingDetailsDraft = (context: ShoppingDetailsContext) => ({
  name: context.name,
  manufacturer: context.manufacturer,
  shopUrl: context.shopUrl ?? "",
  purchaseCost: context.purchaseCost === null ? "" : String(context.purchaseCost),
  purchaseVolumeMl: context.purchaseVolumeMl === null ? "" : String(context.purchaseVolumeMl),
  costPerMl: context.costPerMl === null ? "" : String(context.costPerMl),
  storageContainerId: context.storageContainerId ?? "",
  storagePosition: context.storagePosition ?? ""
});
export type ShoppingDetailsDraft = ReturnType<typeof shoppingDetailsDraft>;
export function updateShoppingDetailsDraft(
  current: ShoppingDetailsDraft,
  values: Partial<ShoppingDetailsDraft>
): ShoppingDetailsDraft {
  const next = { ...current, ...values };
  if (next.purchaseCost !== current.purchaseCost || next.purchaseVolumeMl !== current.purchaseVolumeMl) {
    const cost = parseBulkDecimal(next.purchaseCost);
    const volume = parseBulkDecimal(next.purchaseVolumeMl);
    next.costPerMl =
      cost !== null && cost >= 0 && volume !== null && roundTo(volume, 3) > 0
        ? String(roundTo(roundTo(cost, 2) / roundTo(volume, 3), 6))
        : "";
  }
  return next;
}
export function shoppingDetailsPatch(
  draft: ShoppingDetailsDraft,
  context: ShoppingDetailsContext
): ShoppingDetailsPatch | null {
  const initial = shoppingDetailsDraft(context);
  const patch: ShoppingDetailsPatch = {};
  if (draft.name !== initial.name) patch.name = draft.name;
  if (draft.manufacturer !== initial.manufacturer) patch.manufacturer = draft.manufacturer;
  if (draft.shopUrl !== initial.shopUrl) patch.shopUrl = draft.shopUrl.trim() || null;
  for (const field of ["purchaseCost", "purchaseVolumeMl", "costPerMl"] as const) {
    if (draft[field] === initial[field]) continue;
    const value = parseBulkDecimal(draft[field]);
    if (draft[field].trim() && (value === null || value < 0)) return null;
    patch[field] =
      value === null
        ? null
        : roundTo(value, field === "purchaseCost" ? 2 : field === "purchaseVolumeMl" ? 3 : 6);
  }
  if (
    !draft.costPerMl.trim() &&
    ["purchaseCost", "purchaseVolumeMl", "costPerMl"].some((key) => key in patch)
  ) {
    const cost = patch.purchaseCost === undefined ? context.purchaseCost : patch.purchaseCost;
    const volume = patch.purchaseVolumeMl === undefined ? context.purchaseVolumeMl : patch.purchaseVolumeMl;
    if (cost !== null && volume !== null && volume > 0) patch.costPerMl = roundTo(cost / volume, 6);
  }
  if (
    context.storageEditable &&
    (draft.storageContainerId !== initial.storageContainerId ||
      draft.storagePosition !== initial.storagePosition)
  ) {
    patch.storageContainerId = draft.storageContainerId || null;
    patch.storagePosition = draft.storageContainerId ? draft.storagePosition || null : null;
  }
  const parsed = shoppingDetailsPatchSchema.safeParse(patch);
  return parsed.success ? parsed.data : null;
}
