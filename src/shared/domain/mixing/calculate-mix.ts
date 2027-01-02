import type { Carrier, IngredientRow } from "../../types";
import { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "../../constants";
import { clamp } from "../../utils/math";
import { getIngredientModePolicy } from "./ingredient-mode";

export { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML };

export type MixIngredient = Pick<
  IngredientRow,
  "kind" | "carrier" | "pg_pct" | "vg_pct" | "nic_strength_mg_ml" | "density_g_ml"
>;

export type RecipeInput = {
  pgDensity?: number;
  vgDensity?: number;
  totalMl: number;
  targetNicMgPerMl: number;
  targetPgPct: number;
  targetVgPct: number;
  nicBaseOnlyMode?: boolean;
  vpgOnlyMode?: boolean;
  nicBaseStrength: number;
  nicBaseCarrier: Carrier;
  nicBaseDensity: number;
  nicPgPct?: number;
  nicVgPct?: number;
  precedence?: "PG" | "VG";
  isPreMix?: boolean;
  allowNicInPreMix?: boolean;
  addToPremixStock?: boolean;
  selectedPgIngredientId?: string;
  selectedVgIngredientId?: string;
  selectedNicIngredientId?: string;
  selectedVpgIngredientId?: string;
};

export type RecipeLine = {
  id: string;
  aromaId: string;
  percent: number;
};

export type LineResult = {
  ml: number;
  grams: number;
  pgPct: number;
  vgPct: number;
  totalPct: number;
  nicMgPerMl: number;
  nicMgTotal: number;
};

export type CalcResult = {
  status: "valid" | "invalid";
  lines: Record<string, LineResult>;
  totals: {
    flavorPct: number;
    flavorMl: number;
    flavorGrams: number;
    nicBaseMl: number;
    nicBaseGrams: number;
    nicFromLinesMl: number;
    nicFromLinesGrams: number;
    nicTotalMl: number;
    nicTotalGrams: number;
    nicFromLinesMg: number;
    nicFromNicBaseMg: number;
    nicTotalMg: number;
    nicAchievedMgPerMl: number;
    nicBaseStrengthUsed: number;
    nicPgPctUsed: number;
    nicVgPctUsed: number;
    pgMl: number;
    vgMl: number;
    pgGrams: number;
    vgGrams: number;
    vpgMl: number;
    vpgPgMl: number;
    vpgVgMl: number;
    vpgGrams: number;
    sumMl: number;
    sumGrams: number;
  };
  errors: string[];
  warnings: string[];
};

export type CalcDensityOptions = {
  pgDensity?: number;
  vgDensity?: number;
};

export type MixCarrierTotals = {
  pgMl: number;
  vgMl: number;
};

export const calculateMixCarrierTotals = (calculation: CalcResult, totalMl: number): MixCarrierTotals => {
  const safeTotalMl = Number.isFinite(totalMl) && totalMl > 0 ? totalMl : 0;
  let pgFromLinesMl = 0;
  let vgFromLinesMl = 0;
  for (const line of Object.values(calculation.lines)) {
    pgFromLinesMl += (line.pgPct / 100) * safeTotalMl;
    vgFromLinesMl += (line.vgPct / 100) * safeTotalMl;
  }
  return {
    pgMl:
      calculation.totals.pgMl +
      calculation.totals.vpgPgMl +
      pgFromLinesMl +
      calculation.totals.nicBaseMl * (calculation.totals.nicPgPctUsed / 100),
    vgMl:
      calculation.totals.vgMl +
      calculation.totals.vpgVgMl +
      vgFromLinesMl +
      calculation.totals.nicBaseMl * (calculation.totals.nicVgPctUsed / 100)
  };
};

const zeroTotals = (): CalcResult["totals"] => ({
  flavorPct: 0,
  flavorMl: 0,
  flavorGrams: 0,
  nicBaseMl: 0,
  nicBaseGrams: 0,
  nicFromLinesMl: 0,
  nicFromLinesGrams: 0,
  nicTotalMl: 0,
  nicTotalGrams: 0,
  nicFromLinesMg: 0,
  nicFromNicBaseMg: 0,
  nicTotalMg: 0,
  nicAchievedMgPerMl: 0,
  nicBaseStrengthUsed: 0,
  nicPgPctUsed: 50,
  nicVgPctUsed: 50,
  pgMl: 0,
  vgMl: 0,
  pgGrams: 0,
  vgGrams: 0,
  vpgMl: 0,
  vpgPgMl: 0,
  vpgVgMl: 0,
  vpgGrams: 0,
  sumMl: 0,
  sumGrams: 0
});

export function calcRecipe(
  ingredients: Record<string, MixIngredient>,
  lines: RecipeLine[],
  input: RecipeInput,
  densityOptions?: CalcDensityOptions
): CalcResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const lineResults: Record<string, LineResult> = {};
  const selectedPg = ingredients[String(input.selectedPgIngredientId ?? "")];
  const selectedVg = ingredients[String(input.selectedVgIngredientId ?? "")];
  const pgDensityInput = Number(
    selectedPg?.kind === "PG" ? selectedPg.density_g_ml : (densityOptions?.pgDensity ?? input.pgDensity)
  );
  const vgDensityInput = Number(
    selectedVg?.kind === "VG" ? selectedVg.density_g_ml : (densityOptions?.vgDensity ?? input.vgDensity)
  );
  const pgDensity =
    Number.isFinite(pgDensityInput) && pgDensityInput > 0 ? pgDensityInput : PG_DENSITY_G_PER_ML;
  const vgDensity =
    Number.isFinite(vgDensityInput) && vgDensityInput > 0 ? vgDensityInput : VG_DENSITY_G_PER_ML;

  const totalVolume = input.totalMl;
  if (!Number.isFinite(totalVolume) || totalVolume <= 0) {
    return {
      status: "invalid",
      lines: {},
      totals: zeroTotals(),
      errors: ["ui.warnings.invalidVolume"],
      warnings: ["ui.warnings.invalidVolume"]
    };
  }
  const isPreMix = input.isPreMix ?? false;
  const nicBaseOnlyMode = Boolean(input.nicBaseOnlyMode);
  const vpgOnlyMode = !isPreMix && !nicBaseOnlyMode && Boolean(input.vpgOnlyMode);
  const allowNic = !isPreMix || input.allowNicInPreMix;
  const modePolicy = getIngredientModePolicy({ isPreMix, nicBaseOnlyMode, vpgOnlyMode });
  if (
    modePolicy &&
    lines.some((line) => modePolicy.conflicts(ingredients[line.aromaId]?.kind, Number(line.percent)))
  ) {
    errors.push(modePolicy.error);
  }
  const selectedNicId = String(input.selectedNicIngredientId ?? "").trim();
  const selectedNicIngredient = selectedNicId ? ingredients[selectedNicId] : undefined;
  const selectedNicStrength =
    selectedNicIngredient && Number.isFinite(Number(selectedNicIngredient.nic_strength_mg_ml))
      ? Math.max(0, Number(selectedNicIngredient.nic_strength_mg_ml))
      : 0;
  const fallbackNicPg =
    input.nicPgPct ?? (input.nicBaseCarrier === "VG" ? 0 : input.nicBaseCarrier === "PG" ? 100 : 50);
  const fallbackNicVg =
    input.nicVgPct ?? (input.nicBaseCarrier === "VG" ? 100 : input.nicBaseCarrier === "PG" ? 0 : 50);
  const nicBaseStrength = selectedNicStrength > 0 ? selectedNicStrength : 0;
  const nicPg =
    selectedNicIngredient && Number.isFinite(Number(selectedNicIngredient.pg_pct))
      ? clamp(Number(selectedNicIngredient.pg_pct), 0, 100)
      : clamp(fallbackNicPg, 0, 100);
  const nicVg =
    selectedNicIngredient && Number.isFinite(Number(selectedNicIngredient.vg_pct))
      ? clamp(Number(selectedNicIngredient.vg_pct), 0, 100)
      : clamp(fallbackNicVg, 0, 100);
  const nicBaseDensityRaw =
    selectedNicIngredient && Number.isFinite(Number(selectedNicIngredient.density_g_ml))
      ? Number(selectedNicIngredient.density_g_ml)
      : Number.isFinite(input.nicBaseDensity)
        ? Number(input.nicBaseDensity)
        : Number.NaN;
  const nicBaseDensity =
    Number.isFinite(nicBaseDensityRaw) && nicBaseDensityRaw > 0
      ? nicBaseDensityRaw
      : (nicPg / 100) * pgDensity + (nicVg / 100) * vgDensity;
  const nicTargetMg = nicBaseOnlyMode ? 0 : input.targetNicMgPerMl * totalVolume;

  const selectedVpgId = String(input.selectedVpgIngredientId ?? "").trim();
  const selectedVpgIngredient = selectedVpgId ? ingredients[selectedVpgId] : undefined;
  const vpgPgPct =
    selectedVpgIngredient && Number.isFinite(Number(selectedVpgIngredient.pg_pct))
      ? clamp(Number(selectedVpgIngredient.pg_pct), 0, 100)
      : 0;
  const vpgVgPct =
    selectedVpgIngredient && Number.isFinite(Number(selectedVpgIngredient.vg_pct))
      ? clamp(Number(selectedVpgIngredient.vg_pct), 0, 100)
      : 0;
  const vpgShareSum = vpgPgPct + vpgVgPct;
  const vpgPgShare = vpgShareSum > 0 ? vpgPgPct / vpgShareSum : 0;
  const vpgVgShare = vpgShareSum > 0 ? vpgVgPct / vpgShareSum : 0;
  const vpgDensityRaw =
    selectedVpgIngredient && Number.isFinite(Number(selectedVpgIngredient.density_g_ml))
      ? Number(selectedVpgIngredient.density_g_ml)
      : Number.NaN;
  const vpgDensity =
    Number.isFinite(vpgDensityRaw) && vpgDensityRaw > 0
      ? vpgDensityRaw
      : vpgPgShare * pgDensity + vpgVgShare * vgDensity;

  let flavorMl = 0;
  let flavorGrams = 0;
  let flavorPct = 0;
  let linesMl = 0;
  let linesGrams = 0;
  let pgFromFlavor = 0;
  let vgFromFlavor = 0;
  let nicFromLinesMl = 0;
  let nicFromLinesGrams = 0;
  let nicFromLinesMg = 0;
  let missingIngredient = false;

  for (const line of lines) {
    const ing = line.aromaId && Object.hasOwn(ingredients, line.aromaId) && ingredients[line.aromaId];
    if (!ing) {
      if (line.percent > 0) missingIngredient = true;
      continue;
    }
    if (isPreMix && ing.kind !== "Flavor") {
      lineResults[line.id] = {
        ml: 0,
        grams: 0,
        pgPct: 0,
        vgPct: 0,
        totalPct: 0,
        nicMgPerMl: 0,
        nicMgTotal: 0
      };
      continue;
    }
    const carrier: Carrier = ing.carrier === "VG" ? "VG" : ing.carrier === "Mixed" ? "Mixed" : "PG";
    const pgPct = clamp(
      Number.isFinite(ing.pg_pct) ? ing.pg_pct : carrier === "VG" ? 0 : carrier === "Mixed" ? 50 : 100,
      0,
      100
    );
    const vgPct = clamp(
      Number.isFinite(ing.vg_pct) ? ing.vg_pct : carrier === "VG" ? 100 : carrier === "Mixed" ? 50 : 0,
      0,
      100
    );
    const sumPct = pgPct + vgPct;
    const pgShare = sumPct > 0 ? pgPct / sumPct : 1;
    const vgShare = sumPct > 0 ? vgPct / sumPct : 0;
    const linePercent = Number.isFinite(Number(line.percent)) ? Math.max(0, Number(line.percent)) : 0;
    const ml = (linePercent / 100) * totalVolume;
    const fallbackDensity = pgShare * pgDensity + vgShare * vgDensity;
    const density = ing.density_g_ml && ing.density_g_ml > 0 ? ing.density_g_ml : fallbackDensity;
    const grams = ml * density;
    const nicMgPerMl = isPreMix
      ? 0
      : clamp(Number.isFinite(ing.nic_strength_mg_ml as number) ? (ing.nic_strength_mg_ml as number) : 0, 0);
    const nicMgTotal = nicMgPerMl * ml;
    linesMl += ml;
    linesGrams += grams;
    if (ing.kind === "Flavor") {
      flavorMl += ml;
      flavorGrams += grams;
      flavorPct += totalVolume > 0 ? (ml / totalVolume) * 100 : 0;
    }
    nicFromLinesMg += nicMgTotal;
    if (nicMgPerMl > 0) {
      nicFromLinesMl += ml;
      nicFromLinesGrams += grams;
    }
    const pctOfTotal = totalVolume > 0 ? (ml / totalVolume) * 100 : 0;
    pgFromFlavor += ml * pgShare;
    vgFromFlavor += ml * vgShare;
    const pgPctOfTotal = pctOfTotal * pgShare;
    const vgPctOfTotal = pctOfTotal * vgShare;
    lineResults[line.id] = {
      ml,
      grams,
      pgPct: pgPctOfTotal,
      vgPct: vgPctOfTotal,
      totalPct: pctOfTotal,
      nicMgPerMl,
      nicMgTotal
    };
  }

  // An unknown carrier must not be silently replaced with base.
  if (missingIngredient) {
    errors.push("ui.warnings.ingredientMissing");
    return { status: "invalid", lines: lineResults, totals: zeroTotals(), errors, warnings: [...errors] };
  }

  let nicFromNicBaseMg = allowNic && nicBaseStrength > 0 ? clamp(nicTargetMg - nicFromLinesMg, 0) : 0;
  let nicBaseMl = allowNic && nicBaseStrength > 0 ? nicFromNicBaseMg / nicBaseStrength : 0;
  if (nicBaseOnlyMode) {
    const remainingMl = Math.max(0, totalVolume - linesMl);
    const hasNicotineBase = selectedNicIngredient?.kind === "Nicotine" && nicBaseStrength > 0;
    if (allowNic && remainingMl > totalVolume * 1e-9 && !hasNicotineBase)
      errors.push("ui.warnings.nicBaseRequired");
    nicBaseMl = allowNic && hasNicotineBase ? remainingMl : 0;
    nicFromNicBaseMg = nicBaseMl * nicBaseStrength;
  }
  const nicBaseGrams = allowNic ? nicBaseMl * nicBaseDensity : 0;
  const nicTotalMg = nicFromLinesMg + nicFromNicBaseMg;
  const nicAchievedMgPerMl = totalVolume > 0 ? nicTotalMg / totalVolume : 0;
  const nicTotalMl = nicBaseMl + nicFromLinesMl;
  const nicTotalGrams = nicBaseGrams + nicFromLinesGrams;

  const pgTargetMl = (input.targetPgPct / 100) * totalVolume;
  const vgTargetMl = (input.targetVgPct / 100) * totalVolume;
  const pgFromNic = allowNic ? nicBaseMl * (nicPg / 100) : 0;
  const vgFromNic = allowNic ? nicBaseMl * (nicVg / 100) : 0;

  let pgMl = 0;
  let vgMl = 0;
  let vpgMl = 0;
  let vpgPgMl = 0;
  let vpgVgMl = 0;
  let vpgGrams = 0;
  if (isPreMix) {
    pgMl = 0;
    vgMl = 0;
  } else if (nicBaseOnlyMode) {
    pgMl = 0;
    vgMl = 0;
  } else if (vpgOnlyMode) {
    const canUseVpg = vpgShareSum > 0 && selectedVpgIngredient !== undefined;
    if (canUseVpg) {
      vpgMl = Math.max(0, totalVolume - (linesMl + nicBaseMl));
      vpgPgMl = vpgMl * vpgPgShare;
      vpgVgMl = vpgMl * vpgVgShare;
      vpgGrams = vpgMl * vpgDensity;
    }
  } else if (input.precedence === "VG") {
    const requiredPgMl = Math.max(0, pgTargetMl - pgFromFlavor - pgFromNic);
    const requiredVgMl = Math.max(0, vgTargetMl - vgFromFlavor - vgFromNic);
    const canUseVpg = vpgShareSum > 0 && selectedVpgIngredient !== undefined;
    if (canUseVpg) {
      const maxByPg = vpgPgShare > 0 ? requiredPgMl / vpgPgShare : Number.POSITIVE_INFINITY;
      const maxByVg = vpgVgShare > 0 ? requiredVgMl / vpgVgShare : Number.POSITIVE_INFINITY;
      const targetVpgMl = Math.min(maxByPg, maxByVg);
      const maxByVolume = Math.max(0, totalVolume - (linesMl + nicBaseMl));
      vpgMl = Math.max(0, Math.min(targetVpgMl, maxByVolume));
      vpgPgMl = vpgMl * vpgPgShare;
      vpgVgMl = vpgMl * vpgVgShare;
      vpgGrams = vpgMl * vpgDensity;
    }
    vgMl = Math.max(0, requiredVgMl - vpgVgMl);
    const remaining = Math.max(0, totalVolume - (linesMl + nicBaseMl + vpgMl + vgMl));
    pgMl = Math.min(Math.max(0, requiredPgMl - vpgPgMl), remaining);
  } else {
    // default PG-first
    const requiredPgMl = Math.max(0, pgTargetMl - pgFromFlavor - pgFromNic);
    const requiredVgMl = Math.max(0, vgTargetMl - vgFromFlavor - vgFromNic);
    const canUseVpg = vpgShareSum > 0 && selectedVpgIngredient !== undefined;
    if (canUseVpg) {
      const maxByPg = vpgPgShare > 0 ? requiredPgMl / vpgPgShare : Number.POSITIVE_INFINITY;
      const maxByVg = vpgVgShare > 0 ? requiredVgMl / vpgVgShare : Number.POSITIVE_INFINITY;
      const targetVpgMl = Math.min(maxByPg, maxByVg);
      const maxByVolume = Math.max(0, totalVolume - (linesMl + nicBaseMl));
      vpgMl = Math.max(0, Math.min(targetVpgMl, maxByVolume));
      vpgPgMl = vpgMl * vpgPgShare;
      vpgVgMl = vpgMl * vpgVgShare;
      vpgGrams = vpgMl * vpgDensity;
    }
    pgMl = Math.max(0, requiredPgMl - vpgPgMl);
    const remaining = Math.max(0, totalVolume - (linesMl + nicBaseMl + vpgMl + pgMl));
    vgMl = Math.min(Math.max(0, requiredVgMl - vpgVgMl), remaining);
  }

  const sumMl = linesMl + nicBaseMl + vpgMl + pgMl + vgMl;
  const sumGrams = linesGrams + nicBaseGrams + vpgGrams + pgMl * pgDensity + vgMl * vgDensity;
  const volumeTolerance = Math.abs(totalVolume) * 1e-9;
  const nicotineMassTolerance = Math.abs(totalVolume) * Math.max(1, input.targetNicMgPerMl) * 1e-9;

  if (
    !isPreMix &&
    !nicBaseOnlyMode &&
    !vpgOnlyMode &&
    Math.abs(input.targetPgPct + input.targetVgPct - 100) > 0.01
  ) {
    errors.push("ui.warnings.pgVgNot100");
  }
  if (vpgOnlyMode && (!selectedVpgIngredient || vpgShareSum <= 0)) {
    errors.push("ui.warnings.vpgBaseRequired");
  }
  if (nicBaseMl > 0 && Math.abs(nicPg + nicVg - 100) > 0.01) {
    errors.push("ui.warnings.nicCarrierNot100");
  }
  if (sumMl > totalVolume + volumeTolerance) {
    errors.push("ui.warnings.volumeExceeded");
  }
  if (
    !isPreMix &&
    !nicBaseOnlyMode &&
    !vpgOnlyMode &&
    (Math.abs(pgMl + vpgPgMl + pgFromFlavor + pgFromNic - pgTargetMl) > volumeTolerance ||
      Math.abs(vgMl + vpgVgMl + vgFromFlavor + vgFromNic - vgTargetMl) > volumeTolerance)
  ) {
    errors.push("ui.warnings.carrierTargetNotReached");
  }
  if (!nicBaseOnlyMode && nicFromLinesMg > nicTargetMg + nicotineMassTolerance) {
    errors.push("ui.warnings.nicExceeded");
  }
  if (!isPreMix && !allowNic && !nicBaseOnlyMode && input.targetNicMgPerMl > 0) {
    errors.push("ui.warnings.nicDisabled");
  }
  if (
    allowNic &&
    !nicBaseOnlyMode &&
    input.targetNicMgPerMl > 0 &&
    input.targetNicMgPerMl - nicAchievedMgPerMl > 0.01
  ) {
    errors.push("ui.warnings.nicTargetNotReached");
  }
  warnings.push(...errors);

  return {
    status: errors.length > 0 ? "invalid" : "valid",
    lines: lineResults,
    totals: {
      flavorPct,
      flavorMl,
      flavorGrams,
      nicBaseMl,
      nicBaseGrams,
      nicFromLinesMl,
      nicFromLinesGrams,
      nicTotalMl,
      nicTotalGrams,
      nicFromLinesMg,
      nicFromNicBaseMg,
      nicTotalMg,
      nicAchievedMgPerMl,
      nicBaseStrengthUsed: nicBaseStrength,
      nicPgPctUsed: nicPg,
      nicVgPctUsed: nicVg,
      pgMl,
      vgMl,
      pgGrams: pgMl * pgDensity,
      vgGrams: vgMl * vgDensity,
      vpgMl,
      vpgPgMl,
      vpgVgMl,
      vpgGrams,
      sumMl,
      sumGrams
    },
    errors,
    warnings
  };
}
