import { createTheme } from "../theme";
import { Show } from "solid-js";
import type { UiThemePreference } from "../../shared/ui-theme";
import type { ViewLoadState } from "../components/DeferredView";
import { messages, type BundledLanguage } from "../labels";
import { StatusBar, StatusMessage } from "../status/Status";
import { workflowText, type WorkflowText } from "./text";

export function ViewLoadStatus(props: {
  state: ViewLoadState;
  text: WorkflowText;
  source: string;
  blocking?: boolean;
}) {
  return (
    <StatusMessage
      source={props.source}
      active={props.blocking || !props.state.failed()}
      level={props.state.failed() ? "error" : "info"}
      actions={
        props.state.failed()
          ? [{ id: "retry", label: props.text("ui.common.retry"), run: props.state.retry }]
          : []
      }
    >
      {props.text(props.state.failed() ? "viewLoadFailed" : "ui.common.loading")}
    </StatusMessage>
  );
}

export function ViewLoadShell(props: {
  state: ViewLoadState;
  language: BundledLanguage;
  theme: UiThemePreference;
}) {
  const appearance = createTheme(() => props.theme);
  return (
    <div
      class="app-shell access-shell"
      data-theme={appearance.mode()}
      data-palette={appearance.palette().id}
      style={appearance.style()}
    >
      <main class="access-page" aria-busy={!props.state.failed()}>
        <Show when={props.state.failed()}>
          <ViewLoadStatus
            state={props.state}
            text={workflowText(props.language)}
            source="workspace-load"
            blocking
          />
        </Show>
      </main>
      <StatusBar text={(key) => messages[props.language][key]} />
    </div>
  );
}
