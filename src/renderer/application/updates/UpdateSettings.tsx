import type { UpdateSettings as UpdateOptions } from "../../../shared/application/update-settings-contract";
import { formatApplicationVersion } from "../../../shared/application/application-version";
import { formatDate } from "../../format-date";
import { For, Show, createResource } from "solid-js";
import { SettingsLayout } from "../../components/SettingsPage";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import { updateCancellable, updateRunning, type UpdateStore } from "./store";
import type { UpdateText } from "./text";
import { createSelectBinding } from "../../components/createSelectBinding";
import "./updates.css";

type UpdateSettingsProps = {
  store: UpdateStore;
  text: UpdateText;
  language: string;
  embedded?: boolean;
};
export function UpdateSettings(props: UpdateSettingsProps) {
  return (
    <Show
      when={props.embedded}
      fallback={
        <SettingsLayout title={props.text("title")}>
          <UpdateControls {...props} />
        </SettingsLayout>
      }
    >
      <section class="network-catalog">
        <h2>
          <SettingsHeadingContent icon="appUpdate">{props.text("title")}</SettingsHeadingContent>
        </h2>
        <UpdateControls {...props} />
      </section>
    </Show>
  );
}
function UpdateControls(props: UpdateSettingsProps) {
  const [installedVersion] = createResource(() => props.store.installedVersion());
  const disabled = () => Boolean(props.store.error());
  const date = () => formatDate(props.store.data()?.checkedAt, props.language, true);
  return (
    <div class="update-settings" inert={props.store.busy()} aria-busy={props.store.busy()}>
      <Show when={installedVersion()}>
        {(version) => (
          <p>{props.text("installedVersion", { version: formatApplicationVersion(version()) })}</p>
        )}
      </Show>
      <label class="settings-field">
        {props.text("frequency")}
        <select
          name="update-interval"
          ref={createSelectBinding(
            () =>
              props.store.settings()?.automaticChecks
                ? (props.store.settings()?.interval ?? "daily")
                : "disabled",
            () => ["disabled", "daily", "weekly", "monthly"]
          )}
          value={
            props.store.settings()?.automaticChecks
              ? (props.store.settings()?.interval ?? "daily")
              : "disabled"
          }
          disabled={disabled() || !props.store.settings()?.configured}
          onChange={(event) => {
            const value = event.currentTarget.value as "disabled" | "daily" | "weekly" | "monthly";
            event.currentTarget.value = props.store.settings()?.automaticChecks
              ? (props.store.settings()?.interval ?? "daily")
              : "disabled";
            void props.store.setOptions({
              automaticChecks: value !== "disabled",
              ...(value === "disabled" ? {} : { interval: value })
            });
          }}
        >
          <For each={["disabled", "daily", "weekly", "monthly"] as const}>
            {(value) => <option value={value}>{props.text(value)}</option>}
          </For>
        </select>
      </label>
      <label class="settings-field">
        {props.text("source")}
        <select
          name="update-source"
          ref={createSelectBinding(
            () => props.store.settings()?.source ?? "auto",
            () => ["auto", ...(props.store.settings()?.availableSources ?? [])]
          )}
          value={props.store.settings()?.source ?? "auto"}
          disabled={
            disabled() ||
            !props.store.settings()?.configured ||
            updateRunning(props.store.data()) ||
            props.store.data()?.phase === "downloaded"
          }
          onChange={(event) => {
            const source = event.currentTarget.value as UpdateOptions["source"];
            event.currentTarget.value = props.store.settings()?.source ?? "auto";
            void props.store.setOptions({ source });
          }}
        >
          <option value="auto">{props.text("sourceAuto")}</option>
          <For each={props.store.settings()?.availableSources ?? []}>
            {(source) => <option value={source}>{source === "github" ? "GitHub" : "GitLab"}</option>}
          </For>
        </select>
      </label>
      <p class="field-hint">{props.text("hint")}</p>
      <p>{props.text("lastCheck", { date: date() })}</p>
      <div class="update-actions">
        <button
          type="button"
          title={
            !props.store.settings()?.configured
              ? props.text("unconfigured")
              : !props.store.enabled()
                ? props.text("offline")
                : undefined
          }
          disabled={
            disabled() ||
            !props.store.settings()?.configured ||
            !props.store.enabled() ||
            updateRunning(props.store.data()) ||
            props.store.data()?.phase === "downloaded"
          }
          onClick={() => void props.store.check()}
        >
          {props.text("check")}
        </button>
        <Show when={updateCancellable(props.store.data())}>
          <button type="button" onClick={() => void props.store.cancel()}>
            {props.text("cancel")}
          </button>
        </Show>
      </div>
    </div>
  );
}
