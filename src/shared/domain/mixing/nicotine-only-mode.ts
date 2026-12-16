export const NICOTINE_ONLY_CONFLICT = "ui.warnings.nicBaseOnlyIngredientConflict";

export const isNicotineOnlyIngredientKind = (kind: unknown) => kind === "Flavor" || kind === "Nicotine";

export const isNicotineOnlyLineConflict = (kind: unknown, percent: number) =>
  (kind === "PG" || kind === "VG" || kind === "Other") && Number.isFinite(percent) && percent > 0;
