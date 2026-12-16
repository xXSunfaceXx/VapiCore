import type { IngredientRow } from "./types";

export type IngredientComposition = Pick<
  IngredientRow,
  "kind" | "pg_pct" | "vg_pct" | "nic_strength_mg_ml" | "density_g_ml"
>;

/** Legacy recipe lines can lack a role. A known role must still match today's ingredient. */
export function currentRecipeSource<T extends { kind: string }>(
  ingredient: T | null | undefined,
  savedKind: unknown
): T | null {
  return ingredient && (savedKind == null || ingredient.kind === savedKind) ? ingredient : null;
}

export function ingredientCarrier(pg: number, vg: number): IngredientRow["carrier"] {
  return pg >= 99.999 ? "PG" : vg >= 99.999 ? "VG" : "Mixed";
}

export function baseIngredientKind(pg: number, vg: number, nicotine: number): IngredientRow["kind"] {
  if (nicotine > 0) return "Nicotine";
  if (pg === 100 && vg === 0) return "PG";
  if (vg === 100 && pg === 0) return "VG";
  return "Other";
}

export const ingredientCompositionsMatch = (left: IngredientComposition, right: IngredientComposition) => {
  if (left.kind !== right.kind) return false;
  const leftValues = [left.pg_pct, left.vg_pct, left.nic_strength_mg_ml ?? 0, left.density_g_ml];
  const rightValues = [right.pg_pct, right.vg_pct, right.nic_strength_mg_ml ?? 0, right.density_g_ml];
  return leftValues.every((value, index) => {
    const other = rightValues[index];
    return (
      other !== undefined &&
      Number.isFinite(value) &&
      Number.isFinite(other) &&
      Math.abs(value - other) <= Math.max(1, Math.abs(value), Math.abs(other)) * 1e-9
    );
  });
};
