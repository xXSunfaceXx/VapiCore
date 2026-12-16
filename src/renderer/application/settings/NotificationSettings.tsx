import { For, Show, createSignal, onMount } from "solid-js";
import type { Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { runtimeText } from "./RuntimeSettings";
import type { RuntimeSettingsStore } from "./runtime-store";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";

export function NotificationSettings(props: { store: RuntimeSettingsStore; language: Language }) {
  onMount(() => void props.store.load());
  const text = () => runtimeText(props.language);
  const [test, setTest] = createSignal(0);
  const enabled = () => props.store.data()?.values.notificationsEnabled ?? true;
  const duration = () => props.store.data()?.values.toastDurationSec ?? 7;
  const choices = () =>
    [...new Set([0.5, 1, 2, 3, 5, 7, 10, 15, 30, 60, duration()])].sort((first, second) => first - second);
  const disabled = () =>
    !props.store.data() ||
    (!props.store.busy() && (props.store.active() || props.store.blocked())) ||
    Boolean(props.store.error());
  return (
    <section
      class="runtime-settings"
      data-flow="notification-settings"
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
    >
      <h2>
        <SettingsHeadingContent icon="notifications">{text()("messages")}</SettingsHeadingContent>
      </h2>
      <label class="network-permission">
        <input
          type="checkbox"
          name="notificationsEnabled"
          checked={enabled()}
          disabled={disabled()}
          onChange={(event) => {
            const value = event.currentTarget.checked;
            event.currentTarget.checked = enabled();
            void props.store.change({ key: "notificationsEnabled", value });
          }}
        />
        <span>{text()("notificationsEnabled")}</span>
      </label>
      <p class="field-hint">{text()("notificationHint")}</p>
      <label class="settings-field">
        {text()("notificationDuration")}
        <select
          name="toastDurationSec"
          value={String(duration())}
          disabled={disabled() || !enabled()}
          onChange={(event) => {
            const value = Number(event.currentTarget.value);
            event.currentTarget.value = String(duration());
            void props.store.change({ key: "toastDurationSec", value });
          }}
        >
          <For each={choices()}>
            {(seconds) => (
              <option value={String(seconds)}>{new Intl.NumberFormat(props.language).format(seconds)}</option>
            )}
          </For>
        </select>
      </label>
      <button
        type="button"
        disabled={disabled() || !enabled()}
        onClick={() => setTest((previous) => previous + 1)}
      >
        {text()("notificationTest")}
      </button>
      <Show when={test()} keyed>
        {(_sequence) => (
          <StatusMessage level="success" source="notification-test" transient>
            {text()("notificationExample")}
          </StatusMessage>
        )}
      </Show>
    </section>
  );
}
