import type { IngredientRow, RecipeMixStockShortage } from "../../../shared/types";
import { calculatorValidationTargets } from "./validation-targets";
import { getIngredientModePolicy } from "../../../shared/domain/mixing/ingredient-mode";
import type { WorkflowKey, WorkflowText } from "../text";
import type { Language } from "../../labels";
import { calculationFor, calculationRows, type CalculatorDraft, type CalculationRow } from "./model";

export type CalculatorIssue = {
  id: string;
  key: WorkflowKey;
  targets: string[];
  values?: Record<string, string | number>;
};
export const rowTarget = (row: CalculationRow) =>
  row.base === "nic" ? "nicotine-base" : row.base ? `${row.base}-base` : row.id;

export function calculatorIssues(
  draft: CalculatorDraft,
  rows: readonly CalculationRow[],
  ingredients: readonly IngredientRow[],
  result: ReturnType<typeof calculationFor>,
  attempted: boolean
): CalculatorIssue[] {
  const issues: CalculatorIssue[] = result.errors.map((key) => ({
    id: key,
    key: key as WorkflowKey,
    targets:
      key === "ui.warnings.nicExceeded"
        ? Object.entries(result.lines)
            .filter(([, line]) => line.nicMgTotal > 0)
            .flatMap(([id]) => [id, `percent:${id}`])
        : [...calculatorValidationTargets([key])]
  }));
  const add = (id: string, key: WorkflowKey, targets: string[], values?: CalculatorIssue["values"]) =>
    issues.push({ id, key, targets, values });
  const modePolicy = getIngredientModePolicy(draft.input);
  if (modePolicy) {
    const targets = rows
      .filter((row) => !row.base && modePolicy.conflicts(row.kind, row.percent))
      .flatMap((row) => [row.id, `percent:${row.id}`]);
    const existing = issues.find((issue) => issue.key === modePolicy.error);
    if (existing) existing.targets = targets;
    else if (targets.length) add(modePolicy.error, modePolicy.error, targets);
  }
  const range = (value: number, maximum: number) => Number.isFinite(value) && value >= 0 && value <= maximum;
  if (attempted && draft.input.isPreMix && !draft.input.addToPremixStock)
    add("premix-production", "calculatorPremixProductionRequired", ["premix-production"]);
  if (attempted && !draft.name.trim()) add("name", "calculatorNameRequired", ["name"]);
  if (attempted && (!Number.isInteger(draft.steepDays) || draft.steepDays < 0))
    add("steep-days", "calculatorSteepDaysInvalid", ["steep-days"]);
  if (
    !draft.input.nicBaseOnlyMode &&
    (!draft.input.isPreMix || draft.input.allowNicInPreMix) &&
    !range(draft.input.targetNicMgPerMl, Number.MAX_VALUE)
  )
    add("nicotine", "calculatorNicotineInvalid", ["target-nicotine"]);
  if (
    !draft.input.isPreMix &&
    !draft.input.nicBaseOnlyMode &&
    !draft.input.vpgOnlyMode &&
    (!range(draft.input.targetPgPct, 100) || !range(draft.input.targetVgPct, 100))
  )
    add("carrier", "calculatorPercentInvalid", ["pg-base", "vg-base"]);
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  if (draft.input.addToPremixStock || draft.startSteeping || draft.input.isPreMix) {
    const planned = rows.filter((row) => row.planned);
    if (planned.length) add("planned", "calculatorPlanOnly", planned.map(rowTarget));
  }
  const missing = issues.find((issue) => issue.key === "ui.warnings.ingredientMissing");
  for (const row of rows) {
    if (!row.base && !range(row.percent, 100))
      add(`percent:${row.id}`, "calculatorPercentInvalid", [`percent:${row.id}`]);
    if (row.planned) continue;
    const selected = byId.get(row.ingredientId);
    const expectedKind = row.base ? row.kind : draft.lines.find((line) => line.id === row.id)?.kind;
    if (missing && !row.base && row.percent > 0 && !selected) missing.targets.push(rowTarget(row));
    else if (
      (attempted || row.base || row.percent > 0) &&
      row.ingredientId &&
      (!selected || selected.kind !== expectedKind)
    )
      add(`selection:${row.id}`, "calculatorSelectionChanged", [rowTarget(row)]);
    else if (attempted && !row.base && row.percent > 0 && !selected)
      add(`selection:${row.id}`, "ui.actions.selectIngredient", [rowTarget(row)]);
  }
  if (
    attempted &&
    draft.input.nicBaseOnlyMode &&
    !draft.input.selectedNicIngredientId &&
    !result.errors.includes("ui.warnings.nicBaseRequired")
  )
    add("nicotine-selection", "ui.actions.selectIngredient", ["nicotine-base"]);
  return issues;
}

export const baseSelectionKeys = {
  nic: "selectedNicIngredientId",
  pg: "selectedPgIngredientId",
  vg: "selectedVgIngredientId",
  vpg: "selectedVpgIngredientId"
} as const;

const missingSelection = (key: WorkflowKey) =>
  key === "ui.warnings.ingredientMissing" || key === "calculatorSelectionChanged";

const missingBase = (key: string) =>
  key === "ui.warnings.nicTargetNotReached" ||
  key === "ui.warnings.nicBaseRequired" ||
  key === "ui.warnings.vpgBaseRequired";

// Only the table may omit unresolved selections. Validation, stock and saving use the full draft.
export function calculatorTablePreview(
  draft: CalculatorDraft,
  ingredients: readonly IngredientRow[],
  result: ReturnType<typeof calculationFor>,
  rows: CalculationRow[],
  issues: readonly CalculatorIssue[]
) {
  const omitted = new Set(issues.flatMap(({ key, targets }) => (missingSelection(key) ? targets : [])));
  if (omitted.size) {
    const input = { ...draft.input };
    for (const row of rows) {
      if (row.base && omitted.has(rowTarget(row))) input[baseSelectionKeys[row.base]] = undefined;
    }
    const lines = draft.lines.filter((line) => !omitted.has(line.id));
    result = calculationFor({ input, lines }, ingredients);
    // Keep the original rows, names and editable percentages beside the preview amounts.
    rows = calculationRows(draft, ingredients, result);
  }
  const canPrice =
    result.errors.every(missingBase) && issues.every(({ key }) => missingSelection(key) || missingBase(key));
  return { result, rows, omitted, canPrice };
}

export function shortageText(
  shortage: RecipeMixStockShortage,
  rows: readonly CalculationRow[],
  ingredients: readonly IngredientRow[],
  language: Language,
  text: WorkflowText
) {
  const row = rows.find((entry) =>
    shortage.ingredientId
      ? entry.ingredientId === shortage.ingredientId
      : entry.id === shortage.requirementKey
  );
  const name =
    row && !row.name
      ? text(`labels.typeColor.${row.kind}`)
      : [shortage.manufacturer, shortage.ingredientName].filter(Boolean).join(" · ");
  const format = (value: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(value);
  if (shortage.reason === "missing-selection")
    return text("calculatorMissingBase", { name, needed: format(shortage.requiredMl) });
  const packaged =
    ingredients.find((entry) => entry.id === shortage.ingredientId)?.package_management_enabled === 1;
  return text(packaged ? "calculatorPackageShortage" : "calculatorStockShortage", {
    name,
    needed: format(shortage.requiredMl),
    available: format(shortage.availableMl ?? 0),
    missing: format(shortage.shortfallMl)
  });
}
