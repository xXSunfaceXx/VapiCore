import { ingredientCostPerMl } from "../domain/money/ingredient-cost";
import type { IngredientRow } from "../types";
import { nicotineSolutionDensity } from "../domain/mixing/ingredient-density";
import {
  calculateNicBaseTargetMix,
  NIC_BASE_CALCULATION_TOLERANCES,
  type NicBaseCalculationFailureCode
} from "../domain/mixing/nic-base-calculation";
import {
  BASE_MIX_TYPES,
  baseMixSpecSchema,
  type BaseMixContext,
  type BaseMixSpec,
  type BaseMixRow
} from "./base-mix-contract";

export type BaseMixFailure =
  | NicBaseCalculationFailureCode
  | "missing-source-selection"
  | "manual-volume-required"
  | "nicotine-target-required";
export type BaseMixLine = {
  id: string;
  type: Exclude<BaseMixRow["type"], "">;
  sourceId: string | null;
  nicotine: number;
  pg: number;
  vg: number;
  density: number;
  availableMl: number | null;
  costPerMl: number | null;
  ml: number;
  grams: number;
};
export type BaseMixCalculation =
  | { ok: false; code: BaseMixFailure; invalidRows: string[] }
  | {
      ok: true;
      rows: BaseMixLine[];
      totalMl: number;
      totalGrams: number;
      nicotine: number;
      pg: number;
      vg: number;
      costPerMl: number | null;
    };
export const baseRound = (value: number, digits = 6) => Number(value.toFixed(digits));
export const baseSourceKind = (type: BaseMixRow["type"]) => (type === "VPG" ? "Other" : type);
export const baseAvailableMl = (ingredient: IngredientRow) =>
  baseRound(Math.max(0, Number(ingredient.stock_ml) || 0));
export function baseRequirements(rows: readonly BaseMixLine[]) {
  const result = new Map<string, number>();
  for (const row of rows)
    if (row.sourceId && row.ml > 0)
      result.set(row.sourceId, baseRound((result.get(row.sourceId) ?? 0) + row.ml));
  return result;
}
function outputCarrierPercentages(pg: number, vg: number) {
  // At an endpoint preserve a measurable trace instead of labelling a mixture as pure.
  const roundedPg = baseRound(pg, 2);
  if (roundedPg === 0 && pg > 0) return { pg, vg: 100 - pg };
  if (roundedPg === 100 && vg > 0) return { pg: 100 - vg, vg };
  return { pg: roundedPg, vg: baseRound(100 - roundedPg, 2) };
}

export function calculateBaseMix(
  spec: BaseMixSpec,
  context: Pick<BaseMixContext, "ingredients" | "packageManagementEnabled" | "densities">
): BaseMixCalculation {
  const fail = (code: BaseMixFailure, invalidRows: string[] = []): BaseMixCalculation => ({
    ok: false,
    code,
    invalidRows
  });
  if (!baseMixSpecSchema.safeParse(spec).success) return fail("invalid-input");
  const rows: BaseMixLine[] = [];
  for (const input of spec.rows) {
    if (!input.type) {
      if (!spec.targetEnabled && input.amountMl > 0) return fail("missing-source-selection", [input.id]);
      continue;
    }
    const ingredient = spec.fromStock
      ? context.ingredients.find(
          (row) => row.id === input.ingredientId && row.kind === baseSourceKind(input.type)
        )
      : undefined;
    if (spec.fromStock && !ingredient) return fail("missing-source-selection", [input.id]);
    const pure = input.type === "PG" || input.type === "VG";
    const nicotine = ingredient ? (ingredient.nic_strength_mg_ml ?? 0) : pure ? 0 : input.nicotine;
    if (spec.targetEnabled && spec.target.nicotineMgMl === 0 && (input.type === "Nicotine" || nicotine > 0))
      return fail("nicotine-target-required", [input.id]);
    const pg = ingredient?.pg_pct ?? (pure ? (input.type === "PG" ? 100 : 0) : input.pg);
    const vg = ingredient?.vg_pct ?? (pure ? 100 - pg : input.vg);
    if (
      ![pg, vg, nicotine].every(Number.isFinite) ||
      pg < 0 ||
      vg < 0 ||
      nicotine < 0 ||
      Math.abs(pg + vg - 100) > 0.001
    )
      return fail("invalid-input", [input.id]);
    const availableMl = ingredient ? baseAvailableMl(ingredient) : null;
    if (availableMl !== null && availableMl <= 0) return fail("insufficient-stock", [input.id]);
    const density =
      ingredient?.density_g_ml ??
      nicotineSolutionDensity(pg, vg, nicotine, {
        densityPg: context.densities.pg,
        densityVg: context.densities.vg,
        densityNicotinePure: context.densities.nicotinePure
      });
    if (density === null) return fail("invalid-input", [input.id]);
    if (!Number.isFinite(density) || density <= 0) return fail("invalid-input", [input.id]);
    const cost = ingredientCostPerMl(ingredient);
    rows.push({
      id: input.id,
      type: input.type,
      sourceId: ingredient?.id ?? null,
      nicotine,
      pg,
      vg,
      density,
      availableMl,
      costPerMl: cost !== null && Number.isFinite(cost) && cost >= 0 ? cost : null,
      ml: spec.targetEnabled ? 0 : baseRound(input.amountMl),
      grams: 0
    });
  }
  if (!rows.length) return fail("source-required");
  if (spec.targetEnabled) {
    if (Math.abs(spec.target.pgPct + spec.target.vgPct - 100) > 0.001) return fail("invalid-input");
    const groups = BASE_MIX_TYPES.flatMap((type) => {
      const entries = rows.filter((row) => row.type === type);
      if (!entries.length) return [];
      const weights = entries.map((row) => (spec.fromStock ? row.availableMl! : 1));
      const weight = weights.reduce((sum, value) => sum + value, 0);
      const average = (field: "nicotine" | "pg" | "vg") =>
        baseRound(entries.reduce((sum, row, index) => sum + row[field] * weights[index]!, 0) / weight);
      return [
        {
          type,
          entries,
          weights,
          weight,
          profile: {
            id: type,
            type,
            nicotineMgMl: average("nicotine"),
            pgPct: average("pg"),
            vgPct: average("vg"),
            maxVolumeMl: spec.fromStock ? weight : null,
            priority: BASE_MIX_TYPES.indexOf(type)
          }
        }
      ];
    });
    const solved = calculateNicBaseTargetMix(
      groups.map((group) => group.profile),
      spec.target
    );
    if (!solved.ok)
      return fail(
        solved.code,
        solved.code === "insufficient-stock" ? rows.filter((row) => row.sourceId).map((row) => row.id) : []
      );
    for (const group of groups) {
      const amount = solved.volumesMl[group.type] ?? 0;
      let assigned = 0;
      group.entries.forEach((row, index) => {
        row.ml = baseRound(
          index === group.entries.length - 1
            ? Math.max(0, amount - assigned)
            : (amount * group.weights[index]!) / group.weight
        );
        assigned += row.ml;
      });
    }
  }
  const requirements = baseRequirements(rows);
  const shortage = rows.filter(
    (row) => row.sourceId && (requirements.get(row.sourceId) ?? 0) > row.availableMl!
  );
  if (shortage.length)
    return fail(
      "insufficient-stock",
      shortage.map((row) => row.id)
    );
  for (const row of rows) row.grams = baseRound(row.ml * row.density);
  const totalMl = rows.reduce((sum, row) => sum + row.ml, 0);
  if (totalMl <= 0) return fail("manual-volume-required");
  if (totalMl > 1_000_000) return fail("invalid-input");
  const totalGrams = rows.reduce((sum, row) => sum + row.grams, 0);
  const average = (field: "nicotine" | "pg" | "vg") =>
    rows.reduce((sum, row) => sum + row[field] * row.ml, 0) / totalMl;
  const nicotine = average("nicotine"),
    pg = average("pg"),
    vg = average("vg");
  if (![totalMl, totalGrams, nicotine, pg, vg].every(Number.isFinite)) return fail("numerical-instability");
  if (spec.targetEnabled && spec.target.nicotineMgMl > 0 && nicotine === 0)
    return fail("nicotine-source-required");
  if (
    spec.targetEnabled &&
    (Math.abs(totalMl - spec.target.totalMl) > NIC_BASE_CALCULATION_TOLERANCES.totalMl ||
      Math.abs(nicotine - spec.target.nicotineMgMl) > NIC_BASE_CALCULATION_TOLERANCES.nicotineMgMl ||
      Math.abs(pg - spec.target.pgPct) > NIC_BASE_CALCULATION_TOLERANCES.carrierPct ||
      Math.abs(vg - spec.target.vgPct) > NIC_BASE_CALCULATION_TOLERANCES.carrierPct)
  )
    return fail("numerical-instability");
  const used = rows.filter((row) => row.ml > 0);
  return {
    ok: true,
    rows,
    totalMl: baseRound(totalMl),
    totalGrams: baseRound(totalGrams),
    nicotine: baseRound(nicotine, 3) || nicotine,
    ...outputCarrierPercentages(pg, vg),
    costPerMl:
      used.length && used.every((row) => row.costPerMl !== null)
        ? baseRound(used.reduce((sum, row) => sum + row.ml * row.costPerMl!, 0) / totalMl)
        : null
  };
}
