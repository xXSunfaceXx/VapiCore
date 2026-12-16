import { translate } from "../../translations/runtime";
import texts from "../../../shared/application/base-mix-texts.json";
import type { Language } from "../../labels";
import type { BaseMixFailure } from "../../../shared/application/base-mix-calculation";
import type { ProfileErrorCode } from "../../../shared/application/profile-bridge";
import { errorText, type WorkflowText } from "../text";
export const baseMixText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "base-mix", language, key, values);

export function baseFailureText(code: BaseMixFailure, language: Language, type: string) {
  const keys = {
    "nicotine-target-required": "nicotineTargetRequired",
    "source-required": "status.nicBaseCalcSourceRequired",
    "target-volume-required": "status.nicBaseCalcTargetRequired",
    "nicotine-source-required": "status.nicBaseCalcNeedNicRow",
    "nicotine-strength-required": "status.nicBaseCalcNeedNicStrength",
    "insufficient-stock": "status.nicBaseCalcInsufficientStock",
    "numerical-instability": "status.nicBaseCalcNumericalInstability",
    "invalid-input": "status.nicBaseCalcInvalidInput",
    "target-unreachable": "status.nicBaseCalcImpossible",
    "missing-source-selection": "status.nicBaseCalcMissingSourceSelection",
    "manual-volume-required": "status.nicBaseCalcManualVolumeRequired"
  } as const;
  return baseMixText(language)(keys[code], { type });
}
export function baseErrorText(code: ProfileErrorCode, language: Language, workflow: WorkflowText) {
  const keys = {
    BASE_MIX_CHANGED: "changed",
    BASE_MIX_INVALID: "status.nicBaseCalcInvalidInput",
    BASE_MIX_OUTPUT_INCOMPATIBLE: "status.nicBaseCalcOutputIncompatible",
    BASE_MIX_OUTPUT_SOURCE: "status.nicBaseCalcOutputMatchesSource",
    BASE_MIX_AMBIGUOUS: "ambiguous"
  } as const;
  return code in keys ? baseMixText(language)(keys[code as keyof typeof keys]) : errorText(code, workflow);
}
