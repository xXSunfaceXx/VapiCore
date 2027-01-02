import type { CurrencyCode } from "../../../shared/currency";
import { formatMoney } from "../../format-number";
import type { IngredientRow } from "../../../shared/types";
import {
  fromMoneyMicros,
  multiplyMoneyMicros,
  toMoneyMicros
} from "../../../shared/domain/money/fixed-point";
import { ingredientCostPerMl } from "../../../shared/domain/money/ingredient-cost";
import type { CalculationRow } from "./model";
import type { Language } from "../../labels";

export type CalculationCost = {
  totalMicros: number;
  knownRows: number;
  missingRows: number;
  complete: boolean;
  overflow: boolean;
};

export function calculationCost(
  rows: readonly CalculationRow[],
  ingredients: readonly IngredientRow[]
): CalculationCost {
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  let totalMicros = 0;
  let knownRows = 0;
  let missingRows = 0;
  let overflow = false;
  let quantitiesComplete = true;
  for (const row of rows) {
    const ingredient = row.planned ? undefined : byId.get(row.ingredientId);
    if (!ingredient && (row.ml > 0 || (!row.base && row.percent > 0))) {
      quantitiesComplete = false;
      if (row.ingredientId) missingRows++;
      continue;
    }
    if (!Number.isFinite(row.ml) || row.ml < 0) {
      quantitiesComplete = false;
      continue;
    }
    if (row.ml === 0) continue;
    const unitCost = ingredient ? ingredientCostPerMl(ingredient) : null;
    const amount = multiplyMoneyMicros(toMoneyMicros(unitCost), row.ml);
    if (amount === null) {
      if (unitCost !== null) overflow = true;
      else missingRows++;
      continue;
    }
    if (!Number.isSafeInteger(totalMicros + amount)) {
      overflow = true;
      continue;
    }
    knownRows++;
    totalMicros += amount;
  }
  return {
    totalMicros,
    knownRows,
    missingRows,
    complete: quantitiesComplete && missingRows === 0 && !overflow,
    overflow
  };
}

export function costLabel(cost: CalculationCost, language: Language, currency: CurrencyCode) {
  if (cost.overflow || (!cost.complete && cost.knownRows === 0)) return "—";
  return `${cost.complete ? "" : "≥ "}${formatMoney(fromMoneyMicros(cost.totalMicros) ?? 0, language, currency)}`;
}
