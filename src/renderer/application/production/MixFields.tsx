import { createMemo, For, Show } from "solid-js";
import type { PremixMixIngredientOption, PremixMixPreview, PremixMixSetup } from "../../../shared/types";
import { calculatorValidationTargets } from "../calculator/validation-targets";
import { NumericInput } from "../../components/NumericInput";
import { createSelectBinding } from "../../components/createSelectBinding";
import { formatCalculation, formatDecimal } from "../../format-number";
import type { Language } from "../../labels";
import type { WorkflowText } from "../text";
import type { MixDraft } from "./mix-draft";
import { inputNumber } from "./output-model";

const productionFieldNames = {
  targetMl: "amount",
  nicotine: "targetNicMgMl",
  pg: "targetPgPct",
  vg: "targetVgPct"
} as const;
const numberFields = [
  { key: "targetMl", label: "fields.amount" },
  { key: "nicotine", label: "fields.targetNic" },
  { key: "pg", label: "fields.pg" },
  { key: "vg", label: "fields.vg" }
] as const;
const baseFields = [
  { key: "nicotineId", kind: "nicotine", label: "labels.typeColor.Nicotine" },
  { key: "vpgId", kind: "vpg", label: "labels.typeColor.Other" },
  { key: "pgId", kind: "pg", label: "labels.typeColor.PG" },
  { key: "vgId", kind: "vg", label: "labels.typeColor.VG" }
] as const;

const sourceName = (option: PremixMixIngredientOption) =>
  [option.manufacturer, option.name].filter(Boolean).join(" · ");

function SourceChoiceButton(props: { label: string }) {
  return (
    <button type="button" class="mix-source-choice">
      {props.label}
    </button>
  );
}

export function MixFields(props: {
  prefix: "production" | "premix";
  draft: MixDraft;
  preview: Pick<PremixMixPreview, "achievedNicMgMl" | "achievedPgPct" | "achievedVgPct" | "errors"> | null;
  options: PremixMixSetup["options"];
  invalidSource: (kind: keyof PremixMixSetup["options"]) => boolean;
  onChange: (patch: Partial<MixDraft>) => void;
  disabled: boolean;
  showStock: boolean;
  language: Language;
  workflow: WorkflowText;
}) {
  const format = (value: number) => formatCalculation(value, props.language);
  const fieldValue = (key: (typeof numberFields)[number]["key"]) => {
    if (!props.draft.nicOnly || key === "targetMl") return props.draft[key];
    const preview = props.preview;
    if (!preview || preview.errors.length) return "";
    const actual = {
      nicotine: preview.achievedNicMgMl,
      pg: preview.achievedPgPct,
      vg: preview.achievedVgPct
    };
    return formatDecimal(actual[key], props.language);
  };
  return (
    <>
      <fieldset disabled={props.disabled}>
        <legend>{props.workflow("ui.recipe.targetMixTitle")}</legend>
        <div class="premix-mix-grid">
          <For each={numberFields}>
            {(field) => (
              <label>
                <span>{props.workflow(field.label)}</span>
                <NumericInput
                  name={`${props.prefix}-${props.prefix === "production" ? productionFieldNames[field.key] : field.key}`}
                  min={0}
                  max={field.key === "pg" || field.key === "vg" ? 100 : undefined}
                  wheelStep={field.key === "targetMl" ? 1 : 0.1}
                  inputMode="decimal"
                  value={fieldValue(field.key)}
                  disabled={
                    props.disabled ||
                    (field.key === "nicotine"
                      ? props.draft.nicOnly
                      : field.key === "pg" || field.key === "vg"
                        ? props.draft.nicOnly || props.draft.vpgOnly
                        : false)
                  }
                  aria-invalid={
                    (!props.draft.nicOnly || field.key === "targetMl") &&
                    (!Number.isFinite(inputNumber(props.draft[field.key])) ||
                      (field.key === "targetMl" && inputNumber(props.draft.targetMl) <= 0))
                  }
                  onInput={(event) => props.onChange({ [field.key]: event.currentTarget.value })}
                />
              </label>
            )}
          </For>
        </div>
        <label class="check-field">
          <input
            name={`${props.prefix}-nic-only`}
            type="checkbox"
            role="switch"
            checked={props.draft.nicOnly}
            disabled={props.disabled || props.draft.vpgOnly}
            onChange={(event) => props.onChange({ nicOnly: event.currentTarget.checked })}
          />
          <span>{props.workflow("ui.recipe.nicBaseOnlyModeLabel")}</span>
        </label>
        <label class="check-field">
          <input
            name={`${props.prefix}-vpg-only`}
            type="checkbox"
            role="switch"
            checked={props.draft.vpgOnly}
            disabled={props.disabled || props.draft.nicOnly}
            onChange={(event) => props.onChange({ vpgOnly: event.currentTarget.checked })}
          />
          <span>{props.workflow("ui.recipe.vpgOnlyModeLabel")}</span>
        </label>
      </fieldset>
      <fieldset disabled={props.disabled}>
        <legend>
          {props.workflow(props.prefix === "premix" ? "ui.premixMix.stockIngredients" : "mixBaseIngredients")}
        </legend>
        <div class="premix-mix-grid">
          <For each={baseFields}>
            {(field) => {
              const unavailable = () =>
                !!props.draft[field.key] &&
                !props.options[field.kind].some((option) => option.id === props.draft[field.key]);
              const selectedOption = createMemo<PremixMixIngredientOption | undefined>(
                (previous) =>
                  props.options[field.kind].find((option) => option.id === props.draft[field.key]) ??
                  (previous?.id === props.draft[field.key] ? previous : undefined)
              );
              const selectedName = () => {
                const option = selectedOption();
                return option ? sourceName(option) : "";
              };
              const unavailableName = () =>
                [selectedName(), props.workflow("premixSourceUnavailableOption")].filter(Boolean).join(" · ");
              const selectedLabel = () =>
                unavailable()
                  ? unavailableName()
                  : selectedName() || props.workflow("ui.actions.selectIngredient");
              const selection = createSelectBinding(
                () => props.draft[field.key],
                () => props.options[field.kind]
              );
              return (
                <label>
                  <span>{props.workflow(field.label)}</span>
                  <select
                    ref={selection}
                    name={`${props.prefix}-${field.kind}`}
                    value={props.draft[field.key]}
                    aria-label={props.workflow(field.label)}
                    disabled={
                      props.disabled ||
                      (field.kind === "pg" || field.kind === "vg"
                        ? props.draft.nicOnly || props.draft.vpgOnly
                        : field.kind === "vpg"
                          ? props.draft.nicOnly
                          : false)
                    }
                    aria-invalid={
                      props.invalidSource(field.kind) ||
                      (field.kind === "nicotine" &&
                        calculatorValidationTargets(props.preview?.errors ?? []).has("nicotine-base")) ||
                      (field.kind === "vpg" && props.draft.vpgOnly && !props.draft.vpgId)
                    }
                    title={selectedLabel()}
                    onChange={(event) => props.onChange({ [field.key]: event.currentTarget.value })}
                  >
                    <SourceChoiceButton label={selectedLabel()} />
                    <option value="">{props.workflow("ui.actions.selectIngredient")}</option>
                    <Show when={unavailable()}>
                      <option value={props.draft[field.key]} disabled>
                        {unavailableName()}
                      </option>
                    </Show>
                    <For each={props.options[field.kind]}>
                      {(option) => (
                        <option value={option.id}>
                          {sourceName(option)}
                          {field.kind === "nicotine" && option.nicStrengthMgMl !== null
                            ? ` · ${formatDecimal(option.nicStrengthMgMl, props.language)} mg/ml`
                            : ""}
                          {props.showStock ? ` · ${format(option.stockMl ?? 0)} ml` : ""}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
              );
            }}
          </For>
        </div>
      </fieldset>
    </>
  );
}
