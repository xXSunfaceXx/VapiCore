export type CalculatorValidationTarget =
  | "target-volume"
  | "nicotine-base"
  | "pg-base"
  | "vg-base"
  | "vpg-base"
  | "recipe-lines";

const TARGETS_BY_ERROR: Readonly<Record<string, readonly CalculatorValidationTarget[]>> = {
  "ui.warnings.invalidVolume": ["target-volume"],
  "ui.warnings.nicCarrierNot100": ["nicotine-base"],
  "ui.warnings.nicDisabled": ["nicotine-base"],
  "ui.warnings.nicTargetNotReached": ["nicotine-base"],
  "ui.warnings.nicBaseTooWeak": ["nicotine-base"],
  "ui.warnings.nicBaseCarrierConflict": ["nicotine-base"],
  "ui.warnings.nicBaseRequired": ["nicotine-base"],
  "ui.warnings.pgVgNot100": ["pg-base", "vg-base"],
  "ui.warnings.carrierTargetNotReached": ["pg-base", "vg-base", "recipe-lines"],
  "ui.warnings.premixVolumeMismatch": ["recipe-lines"],
  "ui.warnings.vpgBaseRequired": ["vpg-base"],
  "ui.warnings.volumeExceeded": ["recipe-lines"]
};

export const calculatorValidationTargets = (errorKeys: readonly string[]) =>
  new Set(errorKeys.flatMap((errorKey) => TARGETS_BY_ERROR[errorKey] ?? []));
