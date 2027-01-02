import { formatDate } from "../../format-date";
import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import type { CatalogStore } from "./store";
export function CatalogStatus(props: { store: CatalogStore; text: WorkflowText; language: string }) {
  return (
    <>
      <Show when={props.store.data()?.source === "seed" && !props.store.loading()}>
        <StatusMessage source="catalog-seed" level="info">
          {props.text("catalogOffline", {
            date: formatDate(props.store.data()?.sourceUpdatedAt, props.language)
          })}
        </StatusMessage>
      </Show>
      <Show when={props.store.data()?.source === "empty" && !props.store.loading()}>
        <StatusMessage source="catalog-empty" level="info">
          {props.text("catalogEmpty")}
        </StatusMessage>
      </Show>
      <Show when={props.store.loading()}>
        <StatusMessage source="catalog-loading" active level="info">
          {props.text("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.readError() && !props.store.loading()}>
        <StatusMessage
          source="catalog-read-error"
          level="error"
          actions={[
            {
              id: "reload",
              label: props.text("refresh"),
              disabled: props.store.blocked(),
              run: () => void props.store.reload()
            }
          ]}
        >
          {errorText(props.store.readError()!, props.text)}
        </StatusMessage>
      </Show>
      <CatalogWriteStatus store={props.store} text={props.text} canReload />
    </>
  );
}

export function CatalogWriteStatus(props: { store: CatalogStore; text: WorkflowText; canReload?: boolean }) {
  return (
    <>
      <Show when={props.store.busy()}>
        <StatusMessage source="catalog-saving" active level="info">
          {props.text("ui.packages.saving")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="catalog-write-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={
            props.store.pending()
              ? [{ id: "retry", label: props.text("ui.common.retry"), run: () => void props.store.retry() }]
              : props.canReload
                ? [{ id: "reload", label: props.text("refresh"), run: () => void props.store.reload() }]
                : []
          }
        >
          {props.store.pending() && props.store.error() !== "LOCATION_WRITE_FAILED"
            ? props.text("metadataPending")
            : errorText(props.store.error()!, props.text)}
        </StatusMessage>
      </Show>
      <Show when={props.store.refreshFailed()}>
        <StatusMessage
          source="catalog-refresh"
          level="warning"
          actions={[
            {
              id: "reload",
              label: props.text("refresh"),
              disabled: props.store.blocked(),
              run: () => void props.store.refresh()
            }
          ]}
        >
          {props.text("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show
        when={
          props.store.result() && !props.store.busy() && !props.store.refreshFailed() && !props.store.error()
        }
      >
        <StatusMessage source="catalog-added" level="success">
          {props.text(props.store.result()!.added ? "catalogAdded" : "catalogAlreadyListed")}
        </StatusMessage>
      </Show>
    </>
  );
}
