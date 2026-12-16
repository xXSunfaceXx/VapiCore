import { LanguageOption } from "../components/LanguageOption";
import { ActionFeedback, ActionFeedbackProvider } from "../components/PointerFeedback";
import { ThemeSelect } from "../components/ThemeSelect";
import { createTheme } from "../theme";
import type { UiThemePreference } from "../../shared/ui-theme";
import { For, Show, createSignal, type Accessor, type JSX } from "solid-js";
import { APP_BUNDLED_LANGUAGE_OPTIONS, languageName } from "../../shared/language";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ScalePreferences } from "../../shared/application/scale-contract";
import { defaultWorkspacePreferences } from "../../shared/application/workspace-defaults";
import { messages, type BundledLanguage } from "../labels";
import { StatusBar } from "../status/Status";
import { createScaleStore } from "./settings/scale-store";
import { ScaleStatus } from "./settings/ScaleSettings";
import type { WorkflowText } from "./text";

export function AccessShell(props: {
  bridge?: ProfileBridge;
  language: BundledLanguage;
  theme: UiThemePreference;
  ready?: boolean;
  text: WorkflowText;
  onLanguage: (language: BundledLanguage) => void;
  onTheme: (theme: UiThemePreference) => void;
  children: (scale: Accessor<ScalePreferences>) => JSX.Element;
}) {
  const [preferences, setPreferences] = createSignal(defaultWorkspacePreferences());
  const scale = createScaleStore(
    {
      setUiZoom: (request) =>
        props.bridge
          ? props.bridge.setUiZoom(request)
          : Promise.resolve({ ok: false as const, error: { code: "IPC_DENIED" as const } })
    },
    { value: preferences, update: setPreferences, loaded: () => Boolean(props.bridge), error: () => null },
    window,
    { resetOnDispose: false }
  );
  const appearance = createTheme(() => props.theme);
  return (
    <div
      class="app-shell access-shell"
      data-theme={appearance.mode()}
      data-palette={appearance.palette().id}
      style={appearance.style()}
    >
      <Show when={props.ready !== false}>
        <header class="access-toolbar">
          <select
            aria-label={props.text("ui.setup.languageLabel")}
            value={props.language}
            onChange={(event) => props.onLanguage(event.currentTarget.value as BundledLanguage)}
          >
            <For each={APP_BUNDLED_LANGUAGE_OPTIONS}>
              {(language) => <LanguageOption code={language} label={languageName(language)} />}
            </For>
          </select>
          <ThemeSelect value={props.theme} language={props.language} onChange={props.onTheme} />
        </header>
      </Show>
      <ActionFeedbackProvider>
        <main class="access-page">{props.children(scale.configuration)}</main>
        <ActionFeedback language={props.language} savedLabel={props.text("saved")} />
      </ActionFeedbackProvider>
      <ScaleStatus store={scale} language={props.language} workflow={props.text} />
      <StatusBar text={(key) => messages[props.language][key]} />
    </div>
  );
}
