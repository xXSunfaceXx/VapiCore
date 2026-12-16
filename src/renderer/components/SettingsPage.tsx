import { LanguageOption } from "./LanguageOption";
import { APP_BUNDLED_LANGUAGE_OPTIONS, languageName } from "../../shared/language";
import { createMemo, For, Show, type JSX } from "solid-js";
import type { LabelKey, Language } from "../labels";
import type { SettingsPage as SettingsPageId } from "./Navigation";
import { tableDensities, type TableDensity } from "../table-layout";
import { FunctionalColorsOverview } from "./FunctionalColorsOverview";
import { createSelectBinding } from "./createSelectBinding";
import { ThemeSelect } from "./ThemeSelect";
import { SettingsHeadingContent } from "./SettingsHeadingContent";
import { Icon, type IconName } from "./Icon";
import type { UiThemePreference } from "../../shared/ui-theme";

export function SettingsLayout(props: {
  title: string;
  children: JSX.Element;
  settingsIcon?: boolean;
  icon?: IconName;
}) {
  return (
    <section class="settings-page">
      <div class="settings-content">
        <h1 class="settings-title">
          <Show when={props.settingsIcon !== false}>
            <Show
              when={props.icon}
              fallback={
                <img
                  src={`${import.meta.env.BASE_URL}ui-icons/navigation/Einstellungen.svg`}
                  width="30"
                  height="30"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
              }
            >
              {(icon) => <Icon name={icon()} />}
            </Show>
          </Show>
          <span>{props.title}</span>
        </h1>
        {props.children}
      </div>
    </section>
  );
}

type SettingsProps = {
  appearanceControls?: JSX.Element;
  appearanceFooter?: JSX.Element;
  page: SettingsPageId;
  theme: UiThemePreference;
  density: TableDensity;
  language: Language;
  languageOptions?: readonly { code: Language; name: string }[];
  onTheme: (theme: UiThemePreference) => void;
  onDensity: (density: TableDensity) => void;
  onLanguage: (language: Language) => void;
  text: (key: LabelKey) => string;
};

export function SettingsPage(props: SettingsProps) {
  return (
    <SettingsLayout title={props.text(props.page)}>
      <SettingsContent {...props} />
    </SettingsLayout>
  );
}

export function SettingsContent(props: SettingsProps) {
  const appearance = () => props.page === "appearance";
  const languages = createMemo(
    () =>
      props.languageOptions ??
      APP_BUNDLED_LANGUAGE_OPTIONS.map((code) => ({ code, name: languageName(code) }))
  );
  return (
    <>
      <Show
        when={appearance() || props.page === "translation"}
        fallback={
          <Show when={props.page === "colors"} fallback={<p>{props.text("pending")}</p>}>
            <FunctionalColorsOverview text={props.text} />
          </Show>
        }
      >
        <Show when={appearance()}>
          {props.appearanceControls}
          <label class="settings-field">
            <SettingsHeadingContent icon="appearanceTheme">{props.text("theme")}</SettingsHeadingContent>
            <ThemeSelect value={props.theme} language={props.language} onChange={props.onTheme} />
          </label>
          <label class="settings-field">
            {props.text("density")}
            <select
              name="density"
              value={props.density}
              onChange={(event) => props.onDensity(event.currentTarget.value as TableDensity)}
            >
              <For each={tableDensities}>
                {(density) => <option value={density}>{props.text(density)}</option>}
              </For>
            </select>
          </label>
        </Show>
        <Show when={props.page === "translation"}>
          <label class="settings-field">
            {props.text("language")}
            <select
              ref={createSelectBinding(
                () => props.language,
                () => languages()
              )}
              name="language"
              value={props.language}
              onChange={(event) => props.onLanguage(event.currentTarget.value as Language)}
            >
              <For each={languages()}>
                {(option) => <LanguageOption code={option.code} label={option.name} />}
              </For>
            </select>
          </label>
        </Show>
        <Show when={appearance()}>{props.appearanceFooter}</Show>
      </Show>
    </>
  );
}
