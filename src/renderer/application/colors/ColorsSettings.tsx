import { NumericInput } from "../../components/NumericInput";
import { For } from "solid-js";
import { SettingsLayout } from "../../components/SettingsPage";
import {
  DEFAULT_FUNCTION_COLORS,
  typeColorKeys,
  type FunctionColors
} from "../../../shared/application/function-colors-contract";
import { ColorField } from "./ColorField";
import type { ColorText } from "./text";
import "./colors.css";
const steepFields = [
  ["steepColorFresh", "steepAlphaFresh", "ui.settings.steepFreshColor"],
  ["steepColorHalf", "steepAlphaHalf", "ui.settings.steepHalfColor"],
  ["steepColorDone", "steepAlphaDone", "ui.settings.steepDoneColor"]
] as const;
export function ColorsSettings(props: {
  title: string;
  value: FunctionColors;
  text: ColorText;
  onChange: (value: FunctionColors) => void;
}) {
  const update = (patch: Partial<FunctionColors>) => props.onChange({ ...props.value, ...patch });
  return (
    <SettingsLayout title={props.title}>
      <div class="function-colors-settings">
        <section aria-labelledby="type-colors-title">
          <header>
            <h2 id="type-colors-title">{props.text("ui.settings.typeColors")}</h2>
            <button
              type="button"
              data-reset="types"
              onClick={() => update({ typeColors: { ...DEFAULT_FUNCTION_COLORS.typeColors } })}
            >
              {props.text("ui.settings.defaultColors")}
            </button>
          </header>
          <For each={typeColorKeys}>
            {(kind) => (
              <ColorField
                name={"type-" + kind}
                label={props.text(`labels.typeColor.${kind}`)}
                color={props.value.typeColors[kind]}
                text={props.text}
                onColor={(value) => update({ typeColors: { ...props.value.typeColors, [kind]: value } })}
              />
            )}
          </For>
        </section>
        <section aria-labelledby="steep-colors-title">
          <header>
            <h2 id="steep-colors-title">{props.text("ui.settings.steepRowColorsTitle")}</h2>
            <button
              type="button"
              data-reset="steeping"
              onClick={() =>
                update(
                  Object.fromEntries(
                    steepFields.flatMap(([color, alpha]) => [
                      [color, DEFAULT_FUNCTION_COLORS[color]],
                      [alpha, DEFAULT_FUNCTION_COLORS[alpha]]
                    ])
                  )
                )
              }
            >
              {props.text("ui.settings.defaultColors")}
            </button>
          </header>
          <p class="field-hint">{props.text("ui.settings.steepRowColorsHint")}</p>
          <For each={steepFields}>
            {([color, alpha, label]) => (
              <ColorField
                name={color}
                label={props.text(label)}
                color={props.value[color]}
                alpha={props.value[alpha]}
                text={props.text}
                onColor={(value) => update({ [color]: value })}
                onAlpha={(value) => update({ [alpha]: value })}
              />
            )}
          </For>
          <div class="function-color-retention">
            <For each={["steepDoneHideDays"] as const}>
              {(key) => (
                <label>
                  <span>{props.text(`ui.settings.${key}`)}</span>
                  <div class="function-color-days">
                    <NumericInput
                      type="number"
                      name={key}
                      min="0"
                      max={3650}
                      step="1"
                      value={props.value[key]}
                      onInput={(event) => {
                        if (event.currentTarget.value !== "" && event.currentTarget.validity.valid)
                          update({ [key]: event.currentTarget.valueAsNumber });
                      }}
                      onChange={(event) => {
                        if (event.currentTarget.value === "" && !event.currentTarget.validity.badInput)
                          update({ [key]: 0 });
                        event.currentTarget.value = String(props.value[key]);
                      }}
                    />
                    <span>{props.text("ui.recipe.dayPlural", { days: "" }).trim()}</span>
                  </div>
                </label>
              )}
            </For>
          </div>
        </section>
        <section aria-labelledby="stock-colors-title">
          <h2 id="stock-colors-title">{props.text("ui.settings.stockAlarmTitle")}</h2>
          <label class="function-color-toggle">
            <input
              type="checkbox"
              name="stockAlarmEnabled"
              checked={props.value.stockAlarmEnabled}
              onChange={(event) => update({ stockAlarmEnabled: event.currentTarget.checked })}
            />
            <span>{props.text("ui.settings.stockAlarmEnabled")}</span>
          </label>
          <p class="field-hint">{props.text("ui.settings.stockAlarmHint")}</p>
          <ColorField
            name="stockAlarmColor"
            label={props.text("ui.settings.stockAlarmColor")}
            text={props.text}
            color={props.value.stockAlarmColor}
            alpha={props.value.stockAlarmAlpha}
            disabled={!props.value.stockAlarmEnabled}
            onColor={(value) => update({ stockAlarmColor: value })}
            onAlpha={(value) => update({ stockAlarmAlpha: value })}
          />
        </section>
        <section aria-labelledby="shopping-colors-title">
          <h2 id="shopping-colors-title">{props.text("ui.settings.shoppingOwnedHighlightTitle")}</h2>
          <label class="function-color-toggle">
            <input
              type="checkbox"
              name="shoppingOwnedHighlightEnabled"
              checked={props.value.shoppingOwnedHighlightEnabled}
              onChange={(event) => update({ shoppingOwnedHighlightEnabled: event.currentTarget.checked })}
            />
            <span>{props.text("ui.settings.shoppingOwnedHighlightEnabled")}</span>
          </label>
          <p class="field-hint">{props.text("ui.settings.shoppingOwnedHighlightHint")}</p>
          <ColorField
            name="shoppingOwnedHighlightColor"
            label={props.text("ui.settings.shoppingOwnedHighlightColor")}
            text={props.text}
            color={props.value.shoppingOwnedHighlightColor}
            alpha={props.value.shoppingOwnedHighlightAlpha}
            disabled={!props.value.shoppingOwnedHighlightEnabled}
            onColor={(value) => update({ shoppingOwnedHighlightColor: value })}
            onAlpha={(value) => update({ shoppingOwnedHighlightAlpha: value })}
          />
        </section>
      </div>
    </SettingsLayout>
  );
}
