import type { Language } from "../../labels";
import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import type { IntakeStore } from "./store";
export function IntakeStatus(props: { store: IntakeStore; text: WorkflowText; language: Language }) {
  return (
    <>
      <Show when={props.store.invalid()}>
        <StatusMessage source="intake-validation" level="warning">
          {props.text("invalidFields")}
        </StatusMessage>
      </Show>
      <Show when={props.store.loading() && !props.store.switching()}>
        <StatusMessage source="intake-loading" active level="info">
          {props.text("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage source="intake-saving" active level="info">
          {props.text("ui.packages.saving")}
        </StatusMessage>
      </Show>
      <Show when={props.store.readError() && !props.store.loading()}>
        <StatusMessage
          source="intake-read-error"
          level="error"
          actions={[
            {
              id: "reload",
              label: props.text("refresh"),
              disabled: props.store.locked(),
              run: () => void props.store.load()
            }
          ]}
        >
          {errorText(props.store.readError()!, props.text)}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="intake-write-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={
            props.store.pending()
              ? [{ id: "retry", label: props.text("ui.common.retry"), run: () => void props.store.retry() }]
              : [{ id: "reload", label: props.text("refresh"), run: () => void props.store.load() }]
          }
        >
          {props.store.pending() && props.store.error() !== "LOCATION_WRITE_FAILED"
            ? props.text("metadataPending")
            : errorText(props.store.error()!, props.text)}
        </StatusMessage>
      </Show>
      <Show when={props.store.review() && !props.store.error()}>
        <StatusMessage
          source="intake-review"
          level="warning"
          active
          actions={
            props.store.context()?.packageManagementEnabled
              ? [
                  {
                    id: "apply",
                    label: props.text("ui.actions.apply"),
                    disabled: !props.store.ready(),
                    run: () => void props.store.finishEntry(true)
                  }
                ]
              : []
          }
        >
          {props.text("packageReview")}
        </StatusMessage>
      </Show>
      <Show when={props.store.refreshFailed()}>
        <StatusMessage
          source="intake-refresh"
          level="warning"
          actions={[
            {
              id: "reload",
              label: props.text("refresh"),
              disabled: props.store.locked(),
              run: () => void props.store.refresh()
            }
          ]}
        >
          {props.text("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show
        when={
          props.store.result() && !props.store.busy() && !props.store.error() && !props.store.refreshFailed()
        }
      >
        <StatusMessage source="intake-saved" level="success">
          {props.text("intakeBatchSaved", { count: props.store.appliedCount() })}
        </StatusMessage>
      </Show>
    </>
  );
}
