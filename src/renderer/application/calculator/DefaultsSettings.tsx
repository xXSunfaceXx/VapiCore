import { NumericInput } from "../../components/NumericInput";
import { Show, createEffect, createSignal, onCleanup, untrack, type JSX } from "solid-js";
import {
  calculatorDefaultsSchema,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { roundTo } from "../../../shared/utils/math";
import { SettingsLayout } from "../../components/SettingsPage";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { createOperation, unwrap } from "../operation";
import { errorText, type WorkflowKey, type WorkflowText } from "../text";
import "./defaults.css";

type Fields = Record<keyof CalculatorDefaults, string>;
export const decimalValue = (raw: string): number | null => {
  const value = raw.trim().replace(",", ".");
  return /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)) ? Number(value) : null;
};
const asFields = (value: CalculatorDefaults): Fields =>
  Object.fromEntries(Object.entries(value).map(([key, number]) => [key, String(number)])) as Fields;

export function DefaultsSettings(props: {
  bridge: Pick<ProfileBridge, "saveCalculatorDefaults">;
  value: CalculatorDefaults;
  title: string;
  text: WorkflowText;
  displayControls?: JSX.Element;
  onSaved: (value: CalculatorDefaults) => void;
  onDirty: (dirty: boolean) => void;
  onCritical: (busy: boolean) => void;
}) {
  const [fields, setFields] = createSignal(untrack(() => asFields(props.value)));
  const [baseline, setBaseline] = createSignal(untrack(() => JSON.stringify(fields())));
  const [invalid, setInvalid] = createSignal<string[]>([]);
  const [saved, setSaved] = createSignal(false);
  const [densityEditing, setDensityEditing] = createSignal(false);
  const [densityConfirmation, setDensityConfirmation] = createSignal(false);
  const lockDensities = () => {
    setDensityEditing(false);
    setDensityConfirmation(false);
  };
  const operation = createOperation();
  const dirty = () => JSON.stringify(fields()) !== baseline();
  createEffect(() => props.onDirty(dirty()));
  createEffect(() => props.onCritical(operation.busy()));
  onCleanup(() => {
    props.onDirty(false);
    props.onCritical(false);
  });

  const update = (key: keyof CalculatorDefaults, raw: string) => {
    if (operation.busy() || (key.startsWith("density") && !densityEditing())) return;
    setFields((previous) => {
      const next = { ...previous, [key]: raw };
      const value = decimalValue(raw);
      if ((key === "defaultTargetPg" || key === "defaultTargetVg") && value !== null && value <= 100)
        next[key === "defaultTargetPg" ? "defaultTargetVg" : "defaultTargetPg"] = String(
          roundTo(100 - value, 2)
        );
      if ((key === "defaultNicPg" || key === "defaultNicVg") && value !== null && value <= 100)
        next[key === "defaultNicPg" ? "defaultNicVg" : "defaultNicPg"] = String(roundTo(100 - value, 2));
      return next;
    });
    setInvalid([]);
    setSaved(false);
    operation.clearError();
  };
  const field = (key: keyof CalculatorDefaults, label: WorkflowKey) => (
    <label>
      <span>{props.text(label)}</span>
      <NumericInput
        name={key}
        type="text"
        inputMode={key === "defaultSteepDays" ? "numeric" : "decimal"}
        min={key.startsWith("density") ? 0.2 : key === "defaultRecipeTotalMl" ? 1 : 0}
        max={
          key.startsWith("density")
            ? 3
            : key === "defaultSteepDays"
              ? 3650
              : key === "defaultRecipeTotalMl"
                ? 10000
                : key === "defaultNicBaseStrength"
                  ? 999.99
                  : 100
        }
        wheelStep={key.startsWith("density") ? 0.01 : key === "defaultTargetNic" ? 0.1 : 1}
        required
        disabled={key.startsWith("density") && !densityEditing()}
        value={fields()[key]}
        aria-invalid={invalid().includes(key)}
        onInput={(event) => update(key, event.currentTarget.value)}
      />
    </label>
  );
  const discard = () => {
    lockDensities();
    const next = asFields(props.value);
    setFields(next);
    setBaseline(JSON.stringify(next));
    setInvalid([]);
    setSaved(false);
    operation.clearError();
  };

  return (
    <SettingsLayout title={props.title}>
      {props.displayControls}
      <StatusForm
        class="calculator-defaults"
        errorText={props.text("invalidFields")}
        title={props.text("defaultsScope")}
        onSubmit={() => {
          if (operation.busy() || densityConfirmation()) return;
          const parsed = calculatorDefaultsSchema.safeParse(
            Object.fromEntries(Object.entries(fields()).map(([key, raw]) => [key, decimalValue(raw)]))
          );
          if (!parsed.success) {
            setInvalid(parsed.error.issues.flatMap((issue) => issue.path.map(String)));
            return;
          }
          void operation.runAction(async () => {
            const confirmed = await unwrap(props.bridge.saveCalculatorDefaults(parsed.data));
            props.onSaved(confirmed);
            const next = asFields(confirmed);
            setFields(next);
            setBaseline(JSON.stringify(next));
            setInvalid([]);
            setSaved(true);
            lockDensities();
          });
        }}
      >
        <fieldset class="form-frame" disabled={operation.busy()}>
          <legend>
            <SettingsHeadingContent icon="defaultBaseRatio">
              {props.text("ui.settings.recipeDefaults")}
            </SettingsHeadingContent>
          </legend>
          <div class="defaults-fields">
            {field("defaultRecipeTotalMl", "ui.settings.defaultTotalMl")}
            {field("defaultTargetNic", "ui.settings.defaultTargetNic")}
            {field("defaultTargetPg", "ui.settings.defaultTargetPg")}
            {field("defaultTargetVg", "ui.settings.defaultTargetVg")}
            {field("defaultSteepDays", "ui.settings.defaultSteepDays")}
          </div>
          <p class="defaults-hint">{props.text("recipeDefaultsHint")}</p>
        </fieldset>
        <fieldset class="form-frame" disabled={operation.busy()}>
          <legend>
            <SettingsHeadingContent icon="defaultNicotineRatio">
              {props.text("ui.settings.nicotineBaseDefaults")}
            </SettingsHeadingContent>
          </legend>
          <div class="defaults-fields">
            {field("defaultNicPg", "fields.pgCompact")}
            {field("defaultNicVg", "fields.vgCompact")}
            {field("defaultNicBaseStrength", "ui.ingredient.nicotineMgMl")}
          </div>
          <p class="defaults-hint">{props.text("nicotineDefaultsHint")}</p>
        </fieldset>
        <fieldset class="form-frame" disabled={operation.busy()}>
          <legend>
            <SettingsHeadingContent icon="densityRho">
              {props.text("ui.settings.defaultDensities")}
            </SettingsHeadingContent>
          </legend>
          <label class="check-field density-edit-toggle">
            <input
              name="densityEditing"
              type="checkbox"
              role="switch"
              checked={densityEditing() || densityConfirmation()}
              onChange={(event) => {
                if (operation.busy()) return;
                if (!event.currentTarget.checked) lockDensities();
                else {
                  setSaved(false);
                  setDensityConfirmation(true);
                }
              }}
            />
            <span>{props.text("ui.settings.editDensities")}</span>
          </label>
          <div class="defaults-fields">
            {field("densityPg", "ui.settings.densityPg")}
            {field("densityVg", "ui.settings.densityVg")}
            {field("densityNicotinePure", "ui.settings.densityNic")}
            {field("densityFlavor", "ui.settings.densityFlavor")}
          </div>
        </fieldset>
        <div class="button-row">
          <button type="button" disabled={operation.busy() || !dirty()} onClick={discard}>
            {props.text("ui.actions.cancel")}
          </button>
          <button type="submit" disabled={operation.busy() || densityConfirmation() || !dirty()}>
            {props.text("ui.actions.save")}
          </button>
        </div>
      </StatusForm>
      <Show when={densityConfirmation()}>
        <StatusMessage
          source="density-edit-confirm"
          level="warning"
          decision
          actions={[
            { id: "cancel", label: props.text("ui.actions.cancel"), run: lockDensities },
            {
              id: "confirm",
              label: props.text("ui.settings.confirmDensityEditing"),
              disabled: operation.busy(),
              run: () => {
                if (!densityConfirmation() || operation.busy()) return;
                setDensityEditing(true);
                setDensityConfirmation(false);
              }
            }
          ]}
        >
          {props.text("ui.settings.densityEditingWarning")}
        </StatusMessage>
      </Show>
      <Show when={invalid().length}>
        <StatusMessage level="error">{props.text("invalidFields")}</StatusMessage>
      </Show>
      <Show when={operation.error()}>
        <StatusMessage level="error">{errorText(operation.error()!, props.text)}</StatusMessage>
      </Show>
      <Show when={saved()}>
        <StatusMessage level="success">{props.text("saved")}</StatusMessage>
      </Show>
    </SettingsLayout>
  );
}
