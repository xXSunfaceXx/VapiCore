import { DEFAULT_DATABASE_FILENAME } from "../../../shared/application/database-file-contract";
import { onMount, Show } from "solid-js";
import type { Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import type { DatabaseFileStore } from "./store";
import { databaseFileText } from "./text";
export function DatabaseFileSettings(props: { store: DatabaseFileStore; language: Language }) {
  const text = () => databaseFileText(props.language);
  onMount(() => void props.store.load());
  return (
    <section
      class="profile-location"
      data-database-file
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
    >
      <label class="settings-field">
        <span>{text()("title")}</span>
        <input
          name="database-file-name"
          placeholder={DEFAULT_DATABASE_FILENAME}
          style={{ "text-align": "center" }}
          value={props.store.value()}
          maxLength={120}
          disabled={
            (!props.store.busy() && (props.store.blocked() || props.store.active())) || !props.store.data()
          }
          onInput={(event) => props.store.edit(event.currentTarget.value)}
        />
      </label>
      <button
        type="button"
        data-database-rename
        disabled={
          !props.store.dirty() || (!props.store.busy() && (props.store.active() || props.store.blocked()))
        }
        onClick={() => props.store.request()}
      >
        {text()("rename")}
      </button>
    </section>
  );
}
export function DatabaseFileStatus(props: { store: DatabaseFileStore; language: Language }) {
  const text = () => databaseFileText(props.language);
  return (
    <>
      <Show when={props.store.confirmation() && !props.store.pending()}>
        <StatusMessage
          source="database-file-confirm"
          decision
          level="warning"
          actions={[
            { id: "cancel", label: text()("cancel"), run: props.store.cancel, disabled: props.store.busy() },
            {
              id: "rename",
              label: text()("apply"),
              run: () => void props.store.confirm(),
              disabled: props.store.busy() || props.store.blocked()
            }
          ]}
        >
          {text()("confirm", { name: props.store.confirmation()!.name })}
        </StatusMessage>
      </Show>
      <Show when={props.store.active() && props.store.busy()}>
        <StatusMessage source="database-file-busy" active level="info">
          {text()("busy")}
        </StatusMessage>
      </Show>
      <Show when={props.store.invalid()}>
        <StatusMessage source="database-file-invalid" level="error">
          {text()("invalid")}
        </StatusMessage>
      </Show>
      <Show when={props.store.saved()}>
        <StatusMessage source="database-file-saved" level="success">
          {text()("saved")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="database-file-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[{ id: "retry", label: text()("retry"), run: () => void props.store.retry() }]}
        >
          {text()(
            props.store.error() === "DB_FILE_RECOVERY"
              ? "DB_FILE_RECOVERY"
              : props.store.pending()
                ? "pending"
                : props.store.error() === "DB_FILE_CONFLICT"
                  ? "DB_FILE_CONFLICT"
                  : props.store.error() === "DB_FILE_CHANGED"
                    ? "DB_FILE_CHANGED"
                    : props.store.error() === "DB_FILE_UNSAFE"
                      ? "DB_FILE_UNSAFE"
                      : "DB_FILE_FAILED"
          )}
        </StatusMessage>
      </Show>
    </>
  );
}
