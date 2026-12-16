import { For } from "solid-js";
import type { MassRounding, MassUnit } from "../../../shared/application/workspace-contract";
import type { WorkflowText } from "../text";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import "./runtime.css";

export function MassUnitSettings(props: {
  value: MassUnit;
  rounding: MassRounding;
  text: WorkflowText;
  onChange: (value: MassUnit) => void;
  onRoundingChange: (value: MassRounding) => void;
}) {
  return (
    <section
      class="form-frame runtime-settings mass-unit-settings"
      data-flow="mass-unit-settings"
      aria-labelledby="mass-accuracy-heading"
    >
      <h2 id="mass-accuracy-heading">
        <SettingsHeadingContent icon="calculationAccuracy">
          {props.text("massAccuracyLabel")}
        </SettingsHeadingContent>
      </h2>
      <label class="check-field">
        <span classList={{ "is-active": props.value === "g" }}>g</span>
        <input
          name="mass-in-milligrams"
          type="checkbox"
          role="switch"
          aria-label={props.text("massInMilligrams")}
          checked={props.value === "mg"}
          onChange={(event) => props.onChange(event.currentTarget.checked ? "mg" : "g")}
        />
        <span classList={{ "is-active": props.value === "mg" }}>mg</span>
      </label>
      <div
        class="mass-rounding-options"
        role="radiogroup"
        aria-labelledby="mass-accuracy-heading"
        aria-describedby="mass-accuracy-hint"
      >
        <For each={["exact", "up", "down"] as const}>
          {(rounding) => (
            <label class="mass-rounding-choice">
              <input
                type="radio"
                name="mass-rounding"
                value={rounding}
                checked={props.rounding === rounding}
                onChange={() => props.onRoundingChange(rounding)}
              />
              <span>
                {props.text(
                  rounding === "exact"
                    ? "massRoundingExact"
                    : rounding === "up"
                      ? "massRoundingUp"
                      : "massRoundingDown"
                )}
              </span>
            </label>
          )}
        </For>
      </div>
      <p id="mass-accuracy-hint" class="field-hint">
        {props.text("massAccuracyHint")}
      </p>
    </section>
  );
}
