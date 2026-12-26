import { NumericInput } from "../../components/NumericInput";
import { Show } from "solid-js";
import { colorWithAlpha } from "./presentation";
import type { ColorText } from "./text";
export function ColorField(props: {
  name: string;
  label: string;
  compact?: boolean;
  color: string;
  alpha?: number;
  disabled?: boolean;
  text: ColorText;
  onColor: (value: string) => void;
  onAlpha?: (value: number) => void;
}) {
  return (
    <div class="function-color-field" data-color-field={props.name}>
      <label class="function-color-label" title={props.compact ? props.label : undefined}>
        <span
          class="function-color-swatch"
          style={{ background: colorWithAlpha(props.color, props.alpha ?? 1) }}
        >
          <input
            type="color"
            name={props.name}
            value={props.color}
            disabled={props.disabled}
            aria-label={props.label}
            onInput={(event) => props.onColor(event.currentTarget.value)}
          />
        </span>
        <Show when={!props.compact}>
          <span>{props.label}</span>
        </Show>
      </label>
      <Show when={props.alpha !== undefined}>
        <label class="function-color-alpha">
          <span>{props.text("ui.settings.colorAlphaPercent")}</span>
          <NumericInput
            type="number"
            aria-label={props.label + " · " + props.text("ui.settings.colorAlphaPercent")}
            name={props.name + "-alpha"}
            min="0"
            max="100"
            step="1"
            disabled={props.disabled}
            value={Math.round((props.alpha ?? 1) * 100)}
            onInput={(event) => {
              if (event.currentTarget.value !== "" && event.currentTarget.validity.valid)
                props.onAlpha?.(event.currentTarget.valueAsNumber / 100);
            }}
            onChange={(event) => {
              event.currentTarget.value = String(Math.round((props.alpha ?? 1) * 100));
            }}
          />
        </label>
      </Show>
    </div>
  );
}
