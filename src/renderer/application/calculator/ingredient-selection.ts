import { getIngredientModePolicy } from "../../../shared/domain/mixing/ingredient-mode";
import type { IngredientRow } from "../../../shared/types";
import { formatDecimal } from "../../format-number";
import type { Language } from "../../labels";
import type { CalculationRow } from "./model";

export type IngredientChoice = Pick<IngredientRow, "id" | "name" | "manufacturer" | "kind"> &
  Partial<Pick<IngredientRow, "stock_ml" | "nic_strength_mg_ml">>;

export function nicotineStrengthLabel(ingredient: IngredientChoice | undefined, language: Language) {
  const strength = ingredient?.nic_strength_mg_ml;
  return ingredient?.kind === "Nicotine" && strength != null && Number.isFinite(strength) && strength >= 0
    ? `${formatDecimal(strength, language)} mg/ml`
    : "";
}

export type IngredientSelectionTarget = Pick<
  CalculationRow,
  "id" | "kind" | "base" | "ingredientId" | "name"
>;

export type IngredientSelectionMode = {
  isPreMix?: boolean;
  nicBaseOnlyMode?: boolean;
  vpgOnlyMode?: boolean;
};

const kinds: readonly IngredientRow["kind"][] = ["Flavor", "Nicotine", "Other", "PG", "VG"];

export function ingredientKindsFor(
  target: IngredientSelectionTarget | undefined,
  mode: IngredientSelectionMode = {}
) {
  if (!target) return [];
  if (target.base) return [target.kind];
  const policy = getIngredientModePolicy(mode);
  return kinds.filter((kind) => (mode.isPreMix ? kind === "Flavor" : policy?.accepts(kind) !== false));
}
