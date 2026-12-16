import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { WorkflowText } from "../text";
import type { DiagnosticsStore } from "./store";
import type { DiagnosticsText } from "./text";

export function DiagnosticsStatus(props: {
  store: DiagnosticsStore;
  text: DiagnosticsText;
  workflow: WorkflowText;
  quietLoading?: boolean;
}) {
  const error = () => {
    if (props.store.error() === "LOCATION_WRITE_FAILED") return props.workflow("dataWriteFailed");
    if (props.store.pending()) return props.text("pending");
    switch (props.store.error()) {
      case "NETWORK_DISABLED":
        return props.text("networkRequired");
      case "APPLICATION_LINK_FAILED":
        return props.text("linkFailed");
      case "DIAGNOSTICS_CHANGED":
        return props.text("changed");
      case "DIAGNOSTICS_EXPIRED":
        return props.text("expired");
      case "DIAGNOSTICS_IO":
        return props.text("io");
      case "DIAGNOSTICS_UNAVAILABLE":
        return props.text("unavailable");
      case "DIAGNOSTICS_BUSY":
        return props.text("busy");
      default:
        return props.text("reportFailed");
    }
  };
  return (
    <>
      <Show when={props.store.confirmation() && !props.store.pending()}>
        <StatusMessage
          source="diagnostics-confirm"
          level="warning"
          decision
          actions={[
            {
              id: "cancel",
              label: props.workflow("ui.actions.cancel"),
              disabled: props.store.busy(),
              run: props.store.cancel
            },
            {
              id: "clear",
              label: props.text("clear"),
              danger: true,
              disabled: props.store.busy() || props.store.blocked(),
              run: () => void props.store.clear()
            }
          ]}
        >
          {props.text("clearConfirm")}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy() && !props.quietLoading}>
        <StatusMessage source="diagnostics-loading" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="diagnostics-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[
            { id: "retry", label: props.workflow("ui.common.retry"), run: () => void props.store.retry() }
          ]}
        >
          {error()}
        </StatusMessage>
      </Show>
      <Show when={props.store.data()?.fileStatus === "failed" && !props.store.error()}>
        <StatusMessage source="diagnostics-file-failed" level="error">
          {props.text("failed")}
        </StatusMessage>
      </Show>
      <Show
        when={
          props.store.message() &&
          !props.store.active() &&
          !props.store.error() &&
          props.store.data()?.fileStatus !== "failed"
        }
      >
        <StatusMessage source="diagnostics-result" level="success">
          {props.text(props.store.message()!)}
        </StatusMessage>
      </Show>
    </>
  );
}
