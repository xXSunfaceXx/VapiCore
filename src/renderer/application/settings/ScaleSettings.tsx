import { For, Show } from "solid-js";
import { zoomOptions } from "../../../shared/application/scale-contract";
import texts from "../../../shared/application/scale-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import type { ScaleStore } from "./scale-store";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";

export const scaleText =
  (language: Language) =>
  (key: keyof typeof texts.de, values: Record<string, string | number> = {}) =>
    translate(texts, "scale", language, key, values);

export function ScaleSettings(props: { store: ScaleStore; language: Language }) {
  const text = () => scaleText(props.language);
  const factor = () =>
    props.store.configuration().auto ? props.store.actual() : props.store.configuration().factor;
  const options = () => [...new Set([...zoomOptions, factor()])].sort((first, second) => first - second);
  return (
    <section class="runtime-settings" data-flow="scale-settings">
      <h2>
        <SettingsHeadingContent icon="interfaceScale">{text()("control")}</SettingsHeadingContent>
      </h2>
      <label class="network-permission">
        <input
          type="checkbox"
          name="uiScaleAuto"
          checked={props.store.configuration().auto}
          disabled={props.store.disabled()}
          onChange={(event) => props.store.auto(event.currentTarget.checked)}
        />
        <span>{text()("enableAuto")}</span>
      </label>
      <label class="settings-field">
        {text()("modeManual")}
        <select
          name="uiScale"
          value={String(factor())}
          disabled={props.store.disabled() || props.store.configuration().auto}
          onChange={(event) => props.store.manual(Number(event.currentTarget.value))}
        >
          <For each={options()}>
            {(value) => <option value={String(value)}>{Math.round(value * 100)} %</option>}
          </For>
        </select>
      </label>
      <button type="button" disabled={props.store.disabled()} onClick={() => props.store.reset()}>
        {text()("reset")}
      </button>
      <p class="field-hint">{text()("hint")}</p>
      <p class="field-hint">{text()("wheelHint")}</p>
    </section>
  );
}

export function ScaleStatus(props: { store: ScaleStore; language: Language; workflow: WorkflowText }) {
  return (
    <>
      <Show when={props.store.error()}>
        <StatusMessage
          level="error"
          source="ui-scale"
          actions={[{ id: "retry-scale", label: props.workflow("ui.common.retry"), run: props.store.retry }]}
        >
          {errorText(props.store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={props.store.notice() !== null}>
        <StatusMessage level="info" transient source="ui-scale-changed">
          {scaleText(props.language)("changed", { value: Math.round(props.store.notice()! * 100) })}
        </StatusMessage>
      </Show>
    </>
  );
}
