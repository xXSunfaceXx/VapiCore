import type { RecipeRemixSources } from "../../../shared/application/recipe-remix-contract";
import { inputNumber, type OutputDraft } from "./output-model";

export type MixDraft = {
  targetMl: string;
  nicotine: string;
  pg: string;
  vg: string;
  nicOnly: boolean;
  vpgOnly: boolean;
  pgId: string;
  vgId: string;
  vpgId: string;
  nicotineId: string;
  output: OutputDraft;
};
export function newMixDraft(amount: number, sources: RecipeRemixSources, output: OutputDraft): MixDraft {
  return {
    targetMl: String(amount),
    nicotine: String(sources.targetNicMgMl),
    pg: String(sources.targetPgPct),
    vg: String(sources.targetVgPct),
    nicOnly: sources.nicBaseOnlyMode,
    vpgOnly: sources.vpgOnlyMode,
    pgId: sources.selectedPgIngredientId ?? "",
    vgId: sources.selectedVgIngredientId ?? "",
    vpgId: sources.selectedVpgIngredientId ?? "",
    nicotineId: sources.selectedNicIngredientId ?? "",
    output
  };
}

export function mixDraftSources(draft: MixDraft, digits?: number): RecipeRemixSources {
  const number = (text: string) => {
    const value = inputNumber(text);
    return digits === undefined ? value : Number(value.toFixed(digits));
  };
  return {
    targetNicMgMl: draft.nicOnly ? 0 : number(draft.nicotine),
    targetPgPct: draft.nicOnly ? 0 : number(draft.pg),
    targetVgPct: draft.nicOnly ? 0 : number(draft.vg),
    nicBaseOnlyMode: draft.nicOnly,
    vpgOnlyMode: draft.vpgOnly,
    selectedPgIngredientId: draft.nicOnly || draft.vpgOnly ? null : draft.pgId || null,
    selectedVgIngredientId: draft.nicOnly || draft.vpgOnly ? null : draft.vgId || null,
    selectedVpgIngredientId: draft.nicOnly ? null : draft.vpgId || null,
    selectedNicIngredientId: draft.nicotineId || null
  };
}

export const editMixDraft = <T extends MixDraft>(draft: T, patch: Partial<T>): T => {
  const next = { ...draft, ...patch };
  if (patch.pg !== undefined && Number.isFinite(inputNumber(patch.pg)))
    next.vg = String(Number((100 - inputNumber(patch.pg)).toFixed(2)));
  if (patch.vg !== undefined && Number.isFinite(inputNumber(patch.vg)))
    next.pg = String(Number((100 - inputNumber(patch.vg)).toFixed(2)));
  if (next.nicOnly && next.vpgOnly) return draft;
  if (patch.targetMl !== undefined && next.output.autoCapacity && inputNumber(patch.targetMl) > 0) {
    next.output = { ...next.output, capacity: String(Math.ceil(inputNumber(patch.targetMl))) };
  }
  return next;
};
