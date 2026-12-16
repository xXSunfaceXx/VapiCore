import { baseMixSpecSchema, type BaseMixRow } from "../../../shared/application/base-mix-contract";
import { inputNumber } from "../production/output-model";
import {
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
export type BaseRowDraft = {
  id: string;
  type: BaseMixRow["type"];
  ingredientId: string;
  nicotine: string;
  pg: string;
  vg: string;
  amountMl: string;
};
export type BaseMixDraft = {
  name: string;
  manufacturer: string;
  categories: string[] | null;
  tags: string | null;
  fromStock: boolean;
  targetEnabled: boolean;
  targetMl: string;
  nicotine: string;
  pg: string;
  vg: string;
  rows: BaseRowDraft[];
};
export const newBaseRow = (
  type: BaseRowDraft["type"] = "",
  id: string = crypto.randomUUID(),
  defaults: CalculatorDefaults = defaultCalculatorDefaults()
): BaseRowDraft => ({
  id,
  type,
  ingredientId: "",
  nicotine: type === "Nicotine" ? String(defaults.defaultNicBaseStrength) : "0",
  pg:
    type === "Nicotine"
      ? String(defaults.defaultNicPg)
      : type === "VPG"
        ? "50"
        : type === "VG" || !type
          ? "0"
          : "100",
  vg:
    type === "Nicotine" ? String(defaults.defaultNicVg) : type === "VPG" ? "50" : type === "VG" ? "100" : "0",
  amountMl: "0"
});
export const initialBaseRows = (defaults: CalculatorDefaults = defaultCalculatorDefaults()) =>
  ([defaults.defaultTargetNic > 0 ? "Nicotine" : "", "PG", "VG"] as const).map((type) =>
    newBaseRow(type, crypto.randomUUID(), defaults)
  );
export const newBaseDraft = (
  name: string,
  manufacturer: string,
  defaults: CalculatorDefaults = defaultCalculatorDefaults()
): BaseMixDraft => ({
  name,
  manufacturer,
  categories: null,
  tags: null,
  fromStock: false,
  targetEnabled: true,
  targetMl: String(defaults.defaultRecipeTotalMl),
  nicotine: String(defaults.defaultTargetNic),
  pg: String(defaults.defaultTargetPg),
  vg: String(defaults.defaultTargetVg),
  rows: initialBaseRows(defaults)
});
export function editBaseCarrier<Value extends { pg: string; vg: string }>(
  value: Value,
  patch: Partial<Value>
): Value {
  const next = { ...value, ...patch };
  if (patch.pg !== undefined && Number.isFinite(inputNumber(patch.pg)))
    next.vg = String(Number((100 - inputNumber(patch.pg)).toFixed(6)));
  if (patch.vg !== undefined && Number.isFinite(inputNumber(patch.vg)))
    next.pg = String(Number((100 - inputNumber(patch.vg)).toFixed(6)));
  return next;
}
export function baseSpec(draft: BaseMixDraft) {
  const parsed = baseMixSpecSchema.safeParse({
    fromStock: draft.fromStock,
    targetEnabled: draft.targetEnabled,
    target: draft.targetEnabled
      ? {
          totalMl: inputNumber(draft.targetMl),
          nicotineMgMl: draft.nicotine.trim() ? inputNumber(draft.nicotine) : 0,
          pgPct: inputNumber(draft.pg),
          vgPct: inputNumber(draft.vg)
        }
      : { totalMl: 0, nicotineMgMl: 0, pgPct: 50, vgPct: 50 },
    rows: draft.rows.map((row) => ({
      id: row.id,
      type: draft.fromStock && !row.ingredientId ? "" : row.type,
      ingredientId: draft.fromStock ? row.ingredientId || null : null,
      nicotine:
        draft.fromStock || !row.type || row.type === "PG" || row.type === "VG"
          ? 0
          : inputNumber(row.nicotine),
      pg: draft.fromStock || !row.type ? 0 : inputNumber(row.pg),
      vg: draft.fromStock || !row.type ? 0 : inputNumber(row.vg),
      amountMl: draft.targetEnabled ? 0 : inputNumber(row.amountMl)
    }))
  });
  return parsed.success ? parsed.data : null;
}
