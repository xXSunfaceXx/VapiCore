import type { IngredientRow } from "../../types";
import { calcRecipe, type CalcResult, type RecipeInput, type RecipeLine } from "./calculate-mix";

// Keep the selected source available for correction. Recalculate without it only to
// identify which error the base caused. This fallback can never authorize a mix.
export function calculateMixPreview(
  byId: Record<string, IngredientRow>,
  active: RecipeLine[],
  input: RecipeInput
): CalcResult {
  const result = calcRecipe(byId, active, input);
  const nicotine = byId[input.selectedNicIngredientId ?? ""];
  if (result.status === "valid" || input.nicBaseOnlyMode || nicotine?.kind !== "Nicotine") return result;

  const missingStrength =
    result.totals.nicBaseStrengthUsed === 0 && result.errors.includes("ui.warnings.nicTargetNotReached");
  if (!(missingStrength || result.totals.nicBaseMl > 0)) return result;
  const volumeConflict = result.errors.includes("ui.warnings.volumeExceeded");
  const carrierConflict = result.errors.includes("ui.warnings.carrierTargetNotReached");
  if (!(missingStrength || volumeConflict || carrierConflict)) return result;

  const preview = calcRecipe(byId, active, { ...input, selectedNicIngredientId: undefined });
  const lineMl = Object.values(result.lines).reduce((sum, line) => sum + line.ml, 0);
  const exceedsAvailableVolume =
    volumeConflict &&
    lineMl <= input.totalMl &&
    lineMl + result.totals.nicBaseMl > input.totalMl * (1 + 1e-9);
  const incompatibleCarrier =
    carrierConflict && !preview.errors.includes("ui.warnings.carrierTargetNotReached");
  if (!(missingStrength || exceedsAvailableVolume || incompatibleCarrier)) return result;

  const reason =
    missingStrength || exceedsAvailableVolume
      ? "ui.warnings.nicBaseTooWeak"
      : result.errors.includes("ui.warnings.nicCarrierNot100")
        ? "ui.warnings.nicCarrierNot100"
        : "ui.warnings.nicBaseCarrierConflict";
  const previewIssues = (keys: string[]) => [
    reason,
    ...keys.filter((key) => key !== "ui.warnings.nicTargetNotReached")
  ];
  return {
    ...preview,
    status: "invalid",
    errors: previewIssues(preview.errors),
    warnings: previewIssues(preview.warnings)
  };
}

// A failed formula has no dosages to measure. A shortage alone still has a valid recipe.
export function unavailableAmounts() {
  return {
    canCommit: false,
    components: [],
    shortages: [],
    achievedNicMgMl: 0,
    achievedPgPct: 0,
    achievedVgPct: 0,
    totalGrams: 0,
    costMicros: 0,
    costComplete: false
  };
}
