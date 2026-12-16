import { For, Show, createSignal, onMount, onCleanup } from "solid-js";
import { autoLockMinutesSchema, currencySchema } from "../../../shared/application/runtime-settings-contract";
import texts from "../../../shared/application/runtime-texts.json";
import type { Language } from "../../labels";
import { translate } from "../../translations/runtime";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import type { RuntimeSettingsStore } from "./runtime-store";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import { NumericInput } from "../../components/NumericInput";
import "./runtime.css";

export const runtimeText = (language: Language) => (key: keyof typeof texts.de) =>
  translate(texts, "runtime", language, key);
type Text = ReturnType<typeof runtimeText>;
const disabled = (store: RuntimeSettingsStore) =>
  !store.data() || (!store.busy() && (store.active() || store.blocked())) || Boolean(store.error());
export function CurrencySettings(props: { store: RuntimeSettingsStore; text: Text }) {
  onMount(() => void props.store.load());
  return (
    <section
      class="runtime-settings"
      data-flow="currency-settings"
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
    >
      <label class="settings-field">
        {props.text("currency")}
        <select
          name="currency"
          value={props.store.data()?.values.currency ?? "EUR"}
          disabled={disabled(props.store)}
          onChange={(event) => {
            const value = currencySchema.parse(event.currentTarget.value);
            event.currentTarget.value = props.store.data()?.values.currency ?? "EUR";
            void props.store.change({ key: "currency", value });
          }}
        >
          <For each={currencySchema.options}>
            {(code) => <option value={code}>{props.text(code)}</option>}
          </For>
        </select>
      </label>
      <p class="field-hint">{props.text("currencyHint")}</p>
    </section>
  );
}
export function TraySettings(props: { store: RuntimeSettingsStore; text: Text }) {
  const [minutesDraft, setMinutesDraft] = createSignal<string | null>(null);
  const [minutesInvalid, setMinutesInvalid] = createSignal(false);
  const autoLockEnabled = () => props.store.data()?.values.autoLockEnabled ?? false;
  const autoLockAvailable = () => props.store.data()?.autoLockAvailable ?? false;
  const commitMinutes = async () => {
    const draft = minutesDraft();
    if (draft === null || disabled(props.store) || !autoLockEnabled() || !autoLockAvailable()) return;
    const parsed = autoLockMinutesSchema.safeParse(draft.trim() ? Number(draft) : null);
    setMinutesInvalid(!parsed.success);
    if (!parsed.success) return;
    await props.store.change({ key: "autoLockMinutes", value: parsed.data });
    if (props.store.data()?.values.autoLockMinutes === parsed.data) setMinutesDraft(null);
  };
  onMount(() => {
    void props.store.load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && props.store.data()?.values.trayEnabled)
        void props.store.load();
    }, 2000);
    onCleanup(() => clearInterval(timer));
  });
  return (
    <section
      class="runtime-settings"
      data-flow="tray-settings"
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
    >
      <h2>
        <SettingsHeadingContent icon="tray">{props.text("trayTitle")}</SettingsHeadingContent>
      </h2>
      <For each={["trayEnabled", "closeToTray"] as const}>
        {(key) => (
          <label class="network-permission">
            <input
              type="checkbox"
              checked={props.store.data()?.values[key] ?? false}
              disabled={
                disabled(props.store) ||
                (key === "closeToTray" &&
                  (!props.store.data()?.values.trayEnabled || !props.store.data()?.trayAvailable))
              }
              onChange={(event) => {
                const value = event.currentTarget.checked;
                event.currentTarget.checked = props.store.data()?.values[key] ?? false;
                void props.store.change({ key, value });
              }}
            />
            <span>{props.text(key === "trayEnabled" ? "tray" : "closeToTray")}</span>
          </label>
        )}
      </For>
      <label class="network-permission">
        <input
          name="trayIconTone"
          type="checkbox"
          checked={props.store.data()?.values.trayIconTone === "light"}
          disabled={disabled(props.store)}
          onChange={(event) => {
            const value = event.currentTarget.checked ? "light" : "dark";
            event.currentTarget.checked = props.store.data()?.values.trayIconTone === "light";
            void props.store.change({ key: "trayIconTone", value });
          }}
        />
        <span>{props.text("lightTrayIcon")}</span>
      </label>
      <div class="tray-auto-lock">
        <label class="network-permission">
          <input
            name="autoLockEnabled"
            type="checkbox"
            checked={autoLockEnabled()}
            disabled={disabled(props.store) || (!autoLockAvailable() && !autoLockEnabled())}
            onChange={(event) => {
              const value = event.currentTarget.checked;
              event.currentTarget.checked = autoLockEnabled();
              setMinutesInvalid(false);
              setMinutesDraft(null);
              void props.store.change({ key: "autoLockEnabled", value });
            }}
          />
          <span>{props.text("autoLock")}</span>
        </label>
        <label class="settings-field">
          {props.text("autoLockMinutes")}
          <NumericInput
            name="autoLockMinutes"
            type="number"
            min="1"
            max="60"
            step="1"
            value={minutesDraft() ?? String(props.store.data()?.values.autoLockMinutes ?? 5)}
            disabled={disabled(props.store) || !autoLockAvailable() || !autoLockEnabled()}
            aria-invalid={minutesInvalid() || undefined}
            onInput={(event) => {
              setMinutesDraft(event.currentTarget.value);
              setMinutesInvalid(false);
            }}
            onBlur={() => void commitMinutes()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </label>
        <p class="field-hint">{props.text(autoLockAvailable() ? "autoLockHint" : "autoLockUnavailable")}</p>
        <Show when={minutesInvalid() && autoLockEnabled()}>
          <StatusMessage source="runtime-auto-lock-minutes" level="warning">
            {props.text("autoLockMinutesInvalid")}
          </StatusMessage>
        </Show>
      </div>
    </section>
  );
}
export function RuntimeSettingsStatus(props: {
  store: RuntimeSettingsStore;
  text: Text;
  workflow: WorkflowText;
}) {
  return (
    <>
      <Show when={props.store.error()}>
        <StatusMessage
          source="runtime-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[
            {
              id: "retry",
              label: props.workflow("ui.common.retry"),
              disabled: props.store.busy(),
              run: () => void props.store.retry()
            }
          ]}
        >
          {props.store.pending()
            ? props.workflow("metadataPending")
            : props.store.error() === "TRAY_UNAVAILABLE"
              ? props.text("unavailable")
              : props.store.error() === "AUTO_LOCK_UNAVAILABLE"
                ? props.text("autoLockUnavailable")
                : props.store.error() === "RUNTIME_CHANGED"
                  ? props.text("changed")
                  : errorText(props.store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={props.store.refreshFailed()}>
        <StatusMessage
          source="runtime-refresh"
          active
          level="warning"
          actions={[
            {
              id: "refresh",
              label: props.workflow("refresh"),
              disabled: props.store.busy(),
              run: () => void props.store.retry()
            }
          ]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={props.store.saved() && !props.store.active() && !props.store.error()}>
        <StatusMessage source="runtime-saved" level="success">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
    </>
  );
}
