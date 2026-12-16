import { z } from "zod";
import {
  calculatorDraftRecordSchema,
  calculatorDraftSchema
} from "../../shared/application/calculator-state-contract";
import { recipeRowSchema } from "../../shared/contracts/recipe-records";
import { nonNegativeNumberSchema } from "../../shared/zod-helpers";

// Only persisted v1 snapshots may contain these four pre-v34 readout fields.
// IPC writes and all returned drafts continue to use the current strict contract.
const legacyReadouts = {
  primary_open_package_id: z.string().trim().min(1).nullable().optional(),
  primary_open_package_remaining_ml: nonNegativeNumberSchema.nullable().optional(),
  finished_open_package_id: z.string().trim().min(1).nullable().optional(),
  finished_open_package_remaining_ml: nonNegativeNumberSchema.nullable().optional()
};
const storedDraftSchema = calculatorDraftRecordSchema.safeExtend({
  draft: calculatorDraftSchema.extend({ source: recipeRowSchema.extend(legacyReadouts).nullable() })
});

export function decodeStoredCalculatorDraft(input: unknown) {
  const record = storedDraftSchema.parse(input);
  const source = record.draft.source ? { ...record.draft.source } : null;
  if (source)
    for (const key of Object.keys(legacyReadouts) as (keyof typeof legacyReadouts)[]) delete source[key];
  return calculatorDraftRecordSchema.parse({ ...record, draft: { ...record.draft, source } });
}
