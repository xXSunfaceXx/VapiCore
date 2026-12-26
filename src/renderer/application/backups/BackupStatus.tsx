import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { Language } from "../../labels";
import { errorText, type WorkflowText } from "../text";
import type { BackupStore } from "./store";
import { backupDate, type BackupText } from "./text";
export function BackupStatus(props: {
  store: BackupStore;
  text: BackupText;
  workflow: WorkflowText;
  language: Language;
}) {
  const error = () => {
    const code = props.store.error();
    if (code === "LOCATION_WRITE_FAILED") return errorText(code, props.workflow);
    if (code === "BACKUP_DELETE_PENDING") return props.text("deletePending");
    if (code === "BACKUP_PROTECTION_RECOVERY") return props.text("protectionRecovery");
    if (props.store.pending()) return props.text("pending");
    if (code === "BACKUP_CHANGED") return props.text("changed");
    if (code === "BACKUP_UNSAFE") return props.text("unsafe");
    if (code === "BACKUP_ACCESS_CHANGED") return props.text("accessChanged");
    if (code === "BACKUP_RESTORE_FAILED") return props.text("restoreFailed");
    if (code === "BACKUP_RECOVERY_REQUIRED") return props.text("recovery");
    if (code === "BACKUP_FAILED") return props.text("failed");
    return code ? errorText(code, props.workflow) : "";
  };
  return (
    <>
      <Show when={props.store.confirmation() && !props.store.pending()}>
        <StatusMessage
          source="backup-confirm"
          decision
          level="warning"
          actions={[
            {
              id: "cancel",
              label: props.text("cancel"),
              disabled: props.store.busy(),
              run: props.store.cancel
            },
            {
              id: props.store.confirmationKind(),
              label: props.text(props.store.confirmationKind()),
              danger: true,
              disabled: props.store.busy() || props.store.blocked(),
              run: () => void props.store.confirm()
            }
          ]}
        >
          {props.text(props.store.confirmationKind() === "delete" ? "confirmDelete" : "confirm", {
            date: backupDate(props.store.confirmation()!.createdAt, props.language)
          })}{" "}
          {props.store.confirmationKind() === "restore" ? props.text("confirmSecurity") : ""}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage source="backup-loading" active level="info">
          {props.text("loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="backup-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[{ id: "retry", label: props.text("retry"), run: () => void props.store.retry() }]}
        >
          {error()}
        </StatusMessage>
      </Show>
      <Show when={props.store.data()?.automaticFailure && !props.store.error() && !props.store.active()}>
        <StatusMessage source="backup-automatic-error" level="warning">
          {props.text("automaticFailure")}
        </StatusMessage>
      </Show>
      <Show when={props.store.saved() && !props.store.active() && !props.store.error()}>
        <StatusMessage source="backup-saved" level="success">
          {props.text(props.store.saved()!)}
        </StatusMessage>
      </Show>
    </>
  );
}
