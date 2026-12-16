import { Show, createSignal, onMount } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ApplicationInfo } from "../../../shared/application/settings-contract";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import { StatusMessage } from "../../status/Status";
import { createOperation, unwrap } from "../operation";
import type { WorkflowText } from "../text";
import type { SettingsText } from "./text";

export function ApplicationMenuSettings(props: {
  bridge: Pick<ProfileBridge, "getApplicationInfo" | "writeAppImageMenuEntry">;
  text: SettingsText;
  workflow: WorkflowText;
}) {
  const operation = createOperation();
  const [state, setState] = createSignal<ApplicationInfo["menuEntry"]>();
  const [saved, setSaved] = createSignal(false);
  const writable = () => state() === "missing" || state() === "installed";
  const load = () =>
    operation.runAction(async () => {
      const info = await unwrap(props.bridge.getApplicationInfo());
      setState(info.menuEntry);
    });
  onMount(() => void load());
  const write = () => {
    if (!writable()) return;
    void operation.runAction(async () => {
      setSaved(false);
      await unwrap(props.bridge.writeAppImageMenuEntry());
      setState("installed");
      setSaved(true);
    });
  };
  return (
    <>
      <Show when={state()}>
        <section class="runtime-settings" data-flow="application-menu" aria-busy={operation.busy()}>
          <h2>
            <SettingsHeadingContent icon="tabSettings">{props.text("menuEntryTitle")}</SettingsHeadingContent>
          </h2>
          <button
            type="button"
            data-appimage-menu-entry
            disabled={!writable() || operation.busy()}
            title={state() === "appimage-required" ? props.text("menuEntryRequiresImage") : undefined}
            onClick={write}
          >
            {props.text(state() === "installed" ? "menuEntryRewrite" : "menuEntryCreate")}
          </button>
          <p class="field-hint">{props.text(state() === "blocked" ? "menuEntryBlocked" : "menuEntryHint")}</p>
        </section>
      </Show>
      <Show when={operation.error()}>
        <StatusMessage
          source="application-menu-error"
          level="error"
          actions={
            state() ? [] : [{ id: "retry", label: props.workflow("ui.common.retry"), run: () => void load() }]
          }
        >
          {props.text(state() ? "menuEntryFailed" : "menuEntryReadFailed")}
        </StatusMessage>
      </Show>
      <Show when={saved()}>
        <StatusMessage source="application-menu-saved" level="success">
          {props.text("menuEntrySaved")}
        </StatusMessage>
      </Show>
    </>
  );
}
