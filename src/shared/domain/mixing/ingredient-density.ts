import type { IngredientRow } from "../../types";
import { densityFromCarrier, roundTo } from "../../utils/math";

export const PURE_NICOTINE_DENSITY_G_ML = 1.01;

export type DensityDefaults = {
  densityPg: number;
  densityVg: number;
  densityNicotinePure: number;
  densityFlavor: number;
};

/** Ideal additive-volume estimate, with PG/VG describing the nicotine-free carrier. */
export function nicotineSolutionDensity(
  pg: number,
  vg: number,
  strengthMgMl: number,
  defaults: Pick<DensityDefaults, "densityPg" | "densityVg" | "densityNicotinePure">
): number | null {
  const { densityPg, densityVg, densityNicotinePure } = defaults;
  if (
    ![pg, vg, strengthMgMl, densityPg, densityVg, densityNicotinePure].every(Number.isFinite) ||
    pg < 0 ||
    vg < 0 ||
    Math.abs(pg + vg - 100) > 0.001 ||
    strengthMgMl < 0 ||
    densityPg <= 0 ||
    densityVg <= 0 ||
    densityNicotinePure <= 0
  )
    return null;
  const nicotineMass = strengthMgMl / 1000;
  const nicotineVolume = nicotineMass / densityNicotinePure;
  if (nicotineVolume > 1) return null;
  const carrierDensity = densityFromCarrier(pg, vg, densityPg, densityVg);
  return roundTo(nicotineMass + (1 - nicotineVolume) * carrierDensity, 6);
}

/** Flavor is a PG-carried product reference, not a pure flavoring substance. */
export function ingredientDensity(
  row: Pick<IngredientRow, "kind" | "pg_pct" | "vg_pct" | "nic_strength_mg_ml">,
  defaults: DensityDefaults
): number | null {
  if (row.kind === "Nicotine" && row.nic_strength_mg_ml === null) return null;
  return nicotineSolutionDensity(
    row.pg_pct,
    row.vg_pct,
    row.kind === "Nicotine" ? row.nic_strength_mg_ml! : 0,
    { ...defaults, densityPg: row.kind === "Flavor" ? defaults.densityFlavor : defaults.densityPg }
  );
}

export function defaultNicotineSolutionDensity(
  defaults: DensityDefaults & {
    defaultNicPg: number;
    defaultNicVg: number;
    defaultNicBaseStrength: number;
  }
): number {
  const result = nicotineSolutionDensity(
    defaults.defaultNicPg,
    defaults.defaultNicVg,
    defaults.defaultNicBaseStrength,
    defaults
  );
  if (result === null) throw new Error("Invalid nicotine density defaults");
  return result;
}
