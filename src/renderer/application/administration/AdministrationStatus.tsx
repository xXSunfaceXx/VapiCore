import { Show } from "solid-js";
import type { ProfileErrorCode } from "../../../shared/application/profile-bridge";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
export function AdministrationStatus(props: {
  error: ProfileErrorCode | null;
  saved: boolean;
  busy: boolean;
  pending: boolean;
  refreshFailed: boolean;
  workflow: WorkflowText;
  onRetry: () => void;
  onRefresh: () => void;
}) {
  return (
    <>
      <Show when={props.error}>
        <StatusMessage
          source="administration"
          active={props.pending}
          level="error"
          actions={[
            {
              id: "retry",
              label: props.workflow("ui.common.retry"),
              run: props.onRetry,
              disabled: props.busy
            }
          ]}
        >
          {errorText(props.error!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={props.refreshFailed && !props.error}>
        <StatusMessage
          source="administration-refresh"
          level="warning"
          actions={[
            {
              id: "reload",
              label: props.workflow("ui.common.retry"),
              run: props.onRefresh,
              disabled: props.busy
            }
          ]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={props.saved && !props.refreshFailed && !props.error}>
        <StatusMessage source="administration" level="success">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
    </>
  );
}
