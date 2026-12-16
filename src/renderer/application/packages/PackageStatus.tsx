import { Show, untrack } from "solid-js";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import type { PackageStore } from "./store";
export function PackageStatus(props: { store: PackageStore; workflow: WorkflowText }) {
  const store = untrack(() => props.store);
  return (
    <>
      <Show when={store.context() && !store.context()!.enabled}>
        <StatusMessage source="packages-disabled" level="warning">
          {props.workflow("ui.packages.disabled")}
        </StatusMessage>
      </Show>
      <Show when={store.busy() && store.pending()}>
        <StatusMessage source="packages-busy" active level="info">
          {props.workflow("ui.packages.saving")}
        </StatusMessage>
      </Show>
      <Show when={store.error() && !store.busy()}>
        <StatusMessage
          source="packages-error"
          active={Boolean(store.pending())}
          level="error"
          actions={[
            {
              id: "retry",
              label: props.workflow(store.pending() ? "ui.common.retry" : "refresh"),
              run: () => void (store.pending() ? store.flush() : store.load())
            }
          ]}
        >
          {store.pending() && store.error() !== "LOCATION_WRITE_FAILED"
            ? props.workflow("metadataPending")
            : errorText(store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={store.review() && !store.error()}>
        <StatusMessage
          source="packages-review"
          active
          level="warning"
          actions={[
            {
              id: "apply",
              label: props.workflow("ui.actions.apply"),
              disabled: store.locked(),
              run: () => void store.flush()
            }
          ]}
        >
          {props.workflow("packageReview")}
        </StatusMessage>
      </Show>
      <Show when={!store.error() && store.invalid()}>
        <StatusMessage source="packages-invalid" level="warning">
          {props.workflow(store.rows.some((row) => store.missing(row)) ? "packageMissing" : "packageInvalid")}
        </StatusMessage>
      </Show>
      <Show when={store.refreshFailed()}>
        <StatusMessage
          source="packages-refresh"
          level="warning"
          actions={[
            {
              id: "refresh",
              label: props.workflow("refresh"),
              disabled: store.locked(),
              run: () => void store.refresh()
            }
          ]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={store.saved() && !store.dirty() && !store.refreshFailed() && !store.error()}>
        <StatusMessage source="packages-saved" level="success">
          {props.workflow("ui.packages.autoSaveHint")}
        </StatusMessage>
      </Show>
    </>
  );
}
