import { createEffect, on, createMemo, createSignal, For, onMount, Show } from "solid-js";
import {
  backupIntervalSchema,
  type BackupSettings as Settings
} from "../../../shared/application/backup-contract";
import type { Language } from "../../labels";
import { createSelectBinding } from "../../components/createSelectBinding";
import type { BackupStore } from "./store";
import { backupDate, type BackupText } from "./text";
import "./backups.css";
import { Icon } from "../../components/Icon";

const intervalLabels = {
  disabled: "ui.settings.dbBackupIntervalDisabled",
  hourly: "ui.settings.dbBackupIntervalHourly",
  daily: "ui.settings.dbBackupIntervalDaily",
  weekly: "ui.settings.dbBackupIntervalWeekly",
  monthly: "ui.settings.dbBackupIntervalMonthly"
} as const;
export function BackupSettings(props: {
  store: BackupStore;
  text: BackupText;
  language: Language;
  encrypted: boolean;
  zipBlocked?: boolean;
}) {
  const [selected, setSelected] = createSignal<string | null>("");
  const entries = () => props.store.data()?.entries ?? [];
  const current = createMemo(() =>
    selected() === "" ? (entries()[0] ?? null) : (entries().find((entry) => entry.id === selected()) ?? null)
  );
  const selection = createSelectBinding(() => current()?.id ?? "", entries);
  const blocked = () => !props.store.busy() && (props.store.active() || props.store.blocked());
  onMount(() => void props.store.load());
  createEffect(
    on(
      () => props.store.deletedId(),
      (id) => {
        if (id) setSelected(null);
      },
      { defer: true }
    )
  );
  createEffect(
    on(
      () => props.encrypted,
      () => void props.store.load(),
      { defer: true }
    )
  );
  return (
    <section
      class="backup-settings"
      data-flow="backup-settings"
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
    >
      <h2 class="security-section-title">
        <Icon name="backup" />
        {props.text("ui.settings.dbBackupsTitle")}
      </h2>
      <div class="settings-field">
        <p id="backup-zip-title">{props.text("zipTitle")}</p>
        <button
          name="backup-export-zip"
          type="button"
          aria-describedby="backup-zip-title"
          disabled={props.zipBlocked || blocked() || props.store.busy()}
          onClick={() => void props.store.exportZip()}
        >
          {props.text("createZip")}
        </button>
      </div>
      <label class="settings-field">
        {props.text("ui.settings.dbBackupInterval")}
        <select
          name="backup-interval"
          disabled={blocked() || !props.store.data()}
          value={props.store.data()?.interval ?? "monthly"}
          onChange={(event) => {
            const interval = event.currentTarget.value as Settings["interval"];
            event.currentTarget.value = props.store.data()?.interval ?? "monthly";
            void props.store.interval(interval);
          }}
        >
          <For each={backupIntervalSchema.options}>
            {(interval) => <option value={interval}>{props.text(intervalLabels[interval])}</option>}
          </For>
        </select>
      </label>
      <label class="settings-field">
        {props.text("ui.settings.dbBackupSelection")}
        <select
          ref={selection}
          name="backup-selection"
          disabled={blocked() || !entries().length}
          value={current()?.id ?? ""}
          onChange={(event) => setSelected(event.currentTarget.value || null)}
        >
          <Show when={!current()}>
            <option value="">{props.text(entries().length ? "choose" : "empty")}</option>
          </Show>
          <For each={entries()}>
            {(entry) => (
              <option value={entry.id}>
                {backupDate(entry.createdAt, props.language)} ·{" "}
                {new Intl.NumberFormat(props.language, { maximumFractionDigits: 2 }).format(
                  entry.sizeBytes / 1048576
                )}{" "}
                MiB · {props.text(entry.encrypted ? "encrypted" : "plain")}
              </option>
            )}
          </For>
        </select>
      </label>
      <div class="backup-actions">
        <button
          name="backup-refresh"
          type="button"
          disabled={blocked()}
          onClick={() => void props.store.load()}
        >
          {props.text("refresh")}
        </button>
        <button
          name="backup-create"
          type="button"
          disabled={blocked()}
          onClick={() => void props.store.create()}
        >
          {props.text("create")}
        </button>
        <button
          name="backup-restore"
          type="button"
          disabled={blocked() || props.store.restoreBlocked() || !current()}
          onClick={() => {
            if (current()) props.store.restore(current()!);
          }}
        >
          {props.text("restore")}
        </button>
        <button
          name="backup-delete"
          type="button"
          disabled={blocked() || !current()}
          onClick={() => {
            if (current()) props.store.remove(current()!);
          }}
        >
          {props.text("delete")}
        </button>
      </div>
      <p class="field-hint">{props.text("portable")}</p>
    </section>
  );
}
