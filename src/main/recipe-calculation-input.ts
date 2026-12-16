import type { RecipeInput } from "../shared/domain/mixing/calculate-mix";
import type { RecipeRow } from "../shared/types";
import { PG_DENSITY_G_PER_ML } from "../shared/constants";
import { clamp } from "../shared/utils/math";

export const buildRecipeCalculationInput = (
  recipe: RecipeRow,
  payload: { target?: Record<string, unknown> },
  totalMl: number
): RecipeInput => {
  const selectedId = (value: unknown) => String(value ?? "").trim() || undefined;
  return {
    pgDensity: Number(payload.target?.pgDensity),
    vgDensity: Number(payload.target?.vgDensity),
    totalMl,
    targetNicMgPerMl: Math.max(0, Number(recipe.target_nic_mg_ml) || 0),
    targetPgPct: clamp(Number(recipe.target_pg_pct) || 0, 0, 100),
    targetVgPct: clamp(Number(recipe.target_vg_pct) || 0, 0, 100),
    nicBaseOnlyMode: payload.target?.nicBaseOnlyMode === true,
    vpgOnlyMode: payload.target?.vpgOnlyMode === true,
    nicBaseStrength: Math.max(0, Number(recipe.nic_base_strength) || 0),
    nicBaseCarrier: recipe.nic_base_carrier,
    nicBaseDensity: Math.max(0.0001, Number(recipe.nic_base_density) || PG_DENSITY_G_PER_ML),
    nicPgPct: clamp(Number(recipe.nic_pg_pct) || 0, 0, 100),
    nicVgPct: clamp(Number(recipe.nic_vg_pct) || 0, 0, 100),
    precedence: recipe.precedence === "VG" ? "VG" : "PG",
    isPreMix: Number(recipe.is_premix ?? 0) === 1,
    allowNicInPreMix: Number(recipe.allow_nic_premix ?? 0) === 1,
    selectedPgIngredientId: selectedId(payload.target?.selectedPgIngredientId),
    selectedVgIngredientId: selectedId(payload.target?.selectedVgIngredientId),
    selectedNicIngredientId: selectedId(payload.target?.selectedNicIngredientId),
    selectedVpgIngredientId: selectedId(payload.target?.selectedVpgIngredientId)
  };
};
