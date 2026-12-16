import type { IngredientRow, ShoppingListRow } from "../types";
import { canonicalFlavorKey } from "../flavor-identity";
import { normalizeIdentityText } from "../utils/text-normalize";
import type { FunctionColors } from "./function-colors-contract";

export const isStockAlarmReached = (
  ingredient: Pick<IngredientRow, "stock_ml" | "low_stock_threshold_ml">
) => {
  if (ingredient.stock_ml === null || ingredient.stock_ml === undefined) return false;
  if (ingredient.low_stock_threshold_ml === null || ingredient.low_stock_threshold_ml === undefined)
    return false;
  const stock = Number(ingredient.stock_ml);
  const threshold = Number(ingredient.low_stock_threshold_ml);
  return Number.isFinite(stock) && Number.isFinite(threshold) && threshold >= 0 && stock <= threshold;
};
export function shoppingOwnership(
  ingredients: readonly Pick<IngredientRow, "id" | "name" | "manufacturer" | "is_stashed">[]
) {
  const identity = (manufacturer: string, name: string) =>
    canonicalFlavorKey(manufacturer, name) ||
    (!manufacturer.trim() && normalizeIdentityText(name)
      ? JSON.stringify(["", normalizeIdentityText(name)])
      : "");
  const ids = new Set<string>();
  const identities = new Set<string>();
  for (const ingredient of ingredients) {
    if (Number(ingredient.is_stashed ?? 1) !== 1) continue;
    ids.add(ingredient.id);
    const key = identity(ingredient.manufacturer, ingredient.name);
    if (key) identities.add(key);
  }
  return (row: Pick<ShoppingListRow, "linked_ingredient_id" | "manufacturer" | "name">) =>
    Boolean(row.linked_ingredient_id && ids.has(row.linked_ingredient_id)) ||
    identities.has(identity(row.manufacturer, row.name));
}
export type SteepStage = "fresh" | "half" | "done";
export function liquidSteepStatus(
  days: number,
  started: string | null,
  now: number,
  colors: Pick<FunctionColors, "steepDoneHideDays">
) {
  const duration = Number.isFinite(days) ? Math.max(0, Math.trunc(days)) * 86400000 : 0;
  const start = Date.parse(started ?? "");
  if (!duration || !Number.isFinite(start)) return null;
  const effectiveNow = Math.max(Number.isFinite(now) ? now : Date.now(), start);
  const remaining = start + duration - effectiveNow;
  const stage: SteepStage = remaining <= 0 ? "done" : effectiveNow - start >= duration / 2 ? "half" : "fresh";
  const retention = colors.steepDoneHideDays * 86400000;
  const rowStage = stage === "done" && retention > 0 && -remaining > retention ? null : stage;
  return {
    stage,
    rowStage,
    remainingDays: Math.max(0, Math.ceil(remaining / 86400000)),
    remainingHours: Math.min(24, Math.max(1, Math.ceil(remaining / 3600000))),
    showHours: remaining <= 86400000
  };
}
