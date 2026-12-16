import {
  isNicotineOnlyIngredientKind,
  isNicotineOnlyLineConflict,
  NICOTINE_ONLY_CONFLICT
} from "./nicotine-only-mode";

const nicotineOnlyPolicy = {
  error: NICOTINE_ONLY_CONFLICT,
  accepts: isNicotineOnlyIngredientKind,
  conflicts: isNicotineOnlyLineConflict
} as const;

const vpgOnlyPolicy = {
  error: "ui.warnings.vpgOnlyIngredientConflict" as const,
  accepts: (kind: unknown) => isNicotineOnlyIngredientKind(kind) || kind === "Other",
  conflicts: (kind: unknown, percent: number) =>
    (kind === "PG" || kind === "VG") && Number.isFinite(percent) && percent > 0
};

export const getIngredientModePolicy = (input: {
  isPreMix?: boolean;
  nicBaseOnlyMode?: boolean;
  vpgOnlyMode?: boolean;
}) =>
  input.isPreMix
    ? null
    : input.nicBaseOnlyMode
      ? nicotineOnlyPolicy
      : input.vpgOnlyMode
        ? vpgOnlyPolicy
        : null;
