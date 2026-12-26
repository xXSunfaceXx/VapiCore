import { NumericInput } from "../../components/NumericInput";
import { createMemo, For } from "solid-js";
import { Icon } from "../../components/Icon";
import { SettingsLayout } from "../../components/SettingsPage";
import {
  DEFAULT_FUNCTION_COLORS,
  premixLineKeys,
  statisticsSeriesKeys,
  typeColorKeys,
  type FunctionColors,
  type StatisticsColorKey
} from "../../../shared/application/function-colors-contract";
import { ColorField } from "./ColorField";
import type { Language } from "../../labels";
import type { ResolvedUiTheme } from "../../../shared/ui-theme";
import { statisticsText } from "../statistics/text";
import { statisticsPalette } from "./presentation";
import { colorText, type ColorText } from "./text";
import "./colors.css";
const steepFields = [
  ["steepColorFresh", "steepAlphaFresh", "ui.settings.steepFreshColor"],
  ["steepColorHalf", "steepAlphaHalf", "ui.settings.steepHalfColor"],
  ["steepColorDone", "steepAlphaDone", "ui.settings.steepDoneColor"]
] as const;
function ColorHeader(props: {
  id: string;
  title: string;
  reset: "types" | "steeping" | "statistics";
  text: ColorText;
  onReset: () => void;
}) {
  return (
    <header>
      <h2 id={props.id}>{props.title}</h2>
      <button
        type="button"
        class="icon-button"
        data-reset={props.reset}
        title={props.text("ui.settings.defaultColors")}
        aria-label={props.text("ui.settings.defaultColors")}
        aria-describedby={props.id}
        onClick={() => props.onReset()}
      >
        <Icon name="reset" />
      </button>
    </header>
  );
}

export function ColorsSettings(props: {
  title: string;
  value: FunctionColors;
  language: Language;
  mode: ResolvedUiTheme;
  onChange: (value: FunctionColors) => void;
}) {
  const update = (patch: Partial<FunctionColors>) => props.onChange({ ...props.value, ...patch });
  const text = createMemo(() => colorText(props.language));
  const statistics = createMemo(() => statisticsText(props.language));
  const palette = createMemo(() => statisticsPalette(props.value, props.mode));
  const setStatisticsColor = (key: StatisticsColorKey, value: string) =>
    update({ statisticsColors: { ...props.value.statisticsColors, [key]: value } });
  const label = (key: (typeof statisticsSeriesKeys)[number]) => {
    if (key === "total") return text()("ui.settings.totalLine");
    if (key === "pg" || key === "vg") return key.toUpperCase();
    return statistics()(key);
  };
  return (
    <SettingsLayout title={props.title}>
      <div class="function-colors-settings">
        <section aria-labelledby="type-colors-title">
          <ColorHeader
            id="type-colors-title"
            title={text()("ui.settings.typeColors")}
            reset="types"
            text={text()}
            onReset={() => update({ typeColors: { ...DEFAULT_FUNCTION_COLORS.typeColors } })}
          />
          <For each={typeColorKeys}>
            {(kind) => (
              <ColorField
                name={"type-" + kind}
                label={text()(`labels.typeColor.${kind}`)}
                color={props.value.typeColors[kind]}
                text={text()}
                onColor={(value) => update({ typeColors: { ...props.value.typeColors, [kind]: value } })}
              />
            )}
          </For>
        </section>
        <section aria-labelledby="steep-colors-title">
          <ColorHeader
            id="steep-colors-title"
            title={text()("ui.settings.steepRowColorsTitle")}
            reset="steeping"
            text={text()}
            onReset={() =>
              update(
                Object.fromEntries(
                  steepFields.flatMap(([color, alpha]) => [
                    [color, DEFAULT_FUNCTION_COLORS[color]],
                    [alpha, DEFAULT_FUNCTION_COLORS[alpha]]
                  ])
                )
              )
            }
          />
          <p class="field-hint">{text()("ui.settings.steepRowColorsHint")}</p>
          <For each={steepFields}>
            {([color, alpha, label]) => (
              <ColorField
                name={color}
                label={text()(label)}
                color={props.value[color]}
                alpha={props.value[alpha]}
                text={text()}
                onColor={(value) => update({ [color]: value })}
                onAlpha={(value) => update({ [alpha]: value })}
              />
            )}
          </For>
          <div class="function-color-retention">
            <For each={["steepDoneHideDays"] as const}>
              {(key) => (
                <label>
                  <span>{text()(`ui.settings.${key}`)}</span>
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
                    <span>{text()("ui.recipe.dayPlural", { days: "" }).trim()}</span>
                  </div>
                </label>
              )}
            </For>
          </div>
        </section>
        <section aria-labelledby="stock-colors-title">
          <h2 id="stock-colors-title">{text()("ui.settings.stockAlarmTitle")}</h2>
          <label class="function-color-toggle">
            <input
              type="checkbox"
              name="stockAlarmEnabled"
              checked={props.value.stockAlarmEnabled}
              onChange={(event) => update({ stockAlarmEnabled: event.currentTarget.checked })}
            />
            <span>{text()("ui.settings.stockAlarmEnabled")}</span>
          </label>
          <p class="field-hint">{text()("ui.settings.stockAlarmHint")}</p>
          <ColorField
            name="stockAlarmColor"
            label={text()("ui.settings.stockAlarmColor")}
            text={text()}
            color={props.value.stockAlarmColor}
            alpha={props.value.stockAlarmAlpha}
            disabled={!props.value.stockAlarmEnabled}
            onColor={(value) => update({ stockAlarmColor: value })}
            onAlpha={(value) => update({ stockAlarmAlpha: value })}
          />
        </section>
        <section aria-labelledby="shopping-colors-title">
          <h2 id="shopping-colors-title">{text()("ui.settings.shoppingOwnedHighlightTitle")}</h2>
          <label class="function-color-toggle">
            <input
              type="checkbox"
              name="shoppingOwnedHighlightEnabled"
              checked={props.value.shoppingOwnedHighlightEnabled}
              onChange={(event) => update({ shoppingOwnedHighlightEnabled: event.currentTarget.checked })}
            />
            <span>{text()("ui.settings.shoppingOwnedHighlightEnabled")}</span>
          </label>
          <p class="field-hint">{text()("ui.settings.shoppingOwnedHighlightHint")}</p>
          <ColorField
            name="shoppingOwnedHighlightColor"
            label={text()("ui.settings.shoppingOwnedHighlightColor")}
            text={text()}
            color={props.value.shoppingOwnedHighlightColor}
            alpha={props.value.shoppingOwnedHighlightAlpha}
            disabled={!props.value.shoppingOwnedHighlightEnabled}
            onColor={(value) => update({ shoppingOwnedHighlightColor: value })}
            onAlpha={(value) => update({ shoppingOwnedHighlightAlpha: value })}
          />
        </section>
        <section aria-labelledby="statistics-colors-title">
          <ColorHeader
            id="statistics-colors-title"
            title={text()("ui.settings.statisticsTitle")}
            reset="statistics"
            text={text()}
            onReset={() => update({ statisticsColors: undefined })}
          />
          <div class="statistics-series-colors">
            <For each={statisticsSeriesKeys}>
              {(key) => (
                <ColorField
                  name={`statistics-${key}`}
                  label={label(key)}
                  color={palette()[key]}
                  text={text()}
                  onColor={(value) => setStatisticsColor(key, value)}
                />
              )}
            </For>
          </div>
          <p class="field-hint" id="premix-line-hint">
            {text()("ui.settings.premixLinesHint")}
          </p>
          <div class="statistics-premix-colors" role="group" aria-labelledby="premix-line-hint">
            <For each={premixLineKeys}>
              {(key, index) => (
                <ColorField
                  compact
                  name={`statistics-${key}`}
                  label={text()("ui.settings.premixLine", { number: index() + 1 })}
                  color={palette()[key]}
                  text={text()}
                  onColor={(value) => setStatisticsColor(key, value)}
                />
              )}
            </For>
          </div>
        </section>
      </div>
    </SettingsLayout>
  );
}
