import { For } from "solid-js";
import { UI_THEME_OPTIONS, type UiThemePreference } from "../../shared/ui-theme";
import { workflowText } from "../application/text";
import type { Language } from "../labels";

export function ThemeSelect(props: {
  value: UiThemePreference;
  language: Language;
  onChange: (theme: UiThemePreference) => void;
}) {
  const text = (key: string) =>
    workflowText(props.language)(`ui.setup.${key}` as Parameters<ReturnType<typeof workflowText>>[0]);
  return (
    <select
      name="theme"
      aria-label={text("themeLabel")}
      value={props.value}
      onChange={(event) => props.onChange(event.currentTarget.value as UiThemePreference)}
    >
      <option value="system">{text("themeSystem")}</option>
      <For each={["light", "dark"] as const}>
        {(group) => (
          <optgroup label={text(group === "light" ? "themeGroupLight" : "themeGroupDark")}>
            <For each={UI_THEME_OPTIONS.filter((option) => option.group === group)}>
              {(option) => <option value={option.value}>{text(option.labelKey)}</option>}
            </For>
          </optgroup>
        )}
      </For>
    </select>
  );
}
