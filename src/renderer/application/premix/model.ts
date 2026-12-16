import { inputNumber, newOutputDraft, outputTarget } from "../production/output-model";
import { mixDraftSources, newMixDraft, type MixDraft as PremixDraft } from "../production/mix-draft";
import type { PremixMixCommand } from "../../../shared/types";
import {
  premixCommandSchema,
  outputPackageSchema,
  type PremixContext,
  type OutputPackage
} from "../../../shared/application/premix-contract";

export type { MixDraft as PremixDraft } from "../production/mix-draft";
export { editMixDraft as editPremixDraft } from "../production/mix-draft";
export const newPremixDraft = (context: PremixContext, packageId: string): PremixDraft => {
  const defaults = context.setup.defaults;
  return newMixDraft(
    defaults.targetMl,
    { ...defaults, vpgOnlyMode: false },
    newOutputDraft(defaults.targetMl, packageId)
  );
};
export const premixCommand = (draft: PremixDraft, context: PremixContext): PremixMixCommand | null => {
  const parsed = premixCommandSchema.safeParse({
    recipeId: context.setup.recipeId,
    targetMl: Number(inputNumber(draft.targetMl).toFixed(3)),
    ...mixDraftSources(draft, 2),
    currency: context.currency
  });
  return parsed.success ? parsed.data : null;
};
export const packageTarget = (draft: PremixDraft, context: PremixContext): OutputPackage | null => {
  const command = premixCommand(draft, context);
  if (!command || !context.packageManagementEnabled) return null;
  const target = outputTarget(
    draft.output,
    { enabled: true, inventoryKind: "finished", containers: context.containers },
    command.targetMl
  );
  const parsed = outputPackageSchema.safeParse(target);
  return parsed.success ? parsed.data : null;
};
