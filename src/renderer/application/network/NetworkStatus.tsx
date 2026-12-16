import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { NetworkStore } from "./store";
import type { NetworkKey, NetworkText } from "./text";
export function NetworkStatus(props: { store: NetworkStore; text: NetworkText; quietLoading?: boolean }) {
  const fault = (): NetworkKey => {
    const value = props.store.error();
    return value === "NETWORK_DISABLED"
      ? "disabled"
      : value === "NETWORK_CHANGED"
        ? "changed"
        : value === "NETWORK_BUSY"
          ? "busy"
          : props.store.uncertain()
            ? "uncertain"
            : "readFailed";
  };
  return (
    <>
      <Show when={props.store.loading() && !props.store.data() && !props.quietLoading}>
        <StatusMessage source="network-loading" active level="info">
          {props.text("loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error()}>
        <StatusMessage
          source="network-error"
          active={props.store.uncertain() || props.store.data()?.job.phase === "running"}
          level="error"
          actions={[
            {
              id: "reload",
              label: props.text("reload"),
              disabled: props.store.busy(),
              run: () => void props.store.load()
            }
          ]}
        >
          {props.text(fault())}
        </StatusMessage>
      </Show>
      <Show when={!props.store.error() && props.store.data()?.job.phase === "running"}>
        <StatusMessage
          source="network-progress"
          active
          level="info"
          actions={[
            {
              id: "cancel",
              label: props.text("cancel"),
              disabled: props.store.busy(),
              run: () => void props.store.cancel()
            }
          ]}
        >
          {props.store.data()!.job.retryAt
            ? props.text("retrying", { attempt: props.store.data()!.job.retryAttempt + 1 })
            : props.text(props.store.data()!.job.stage === "curves" ? "curveProgress" : "progress", {
                value:
                  props.store.data()!.job.stage === "curves"
                    ? props.store.data()!.job.curveOffset +
                      " / " +
                      (props.store.data()!.job.curveTotal ?? "—")
                    : props.store.data()!.job.offset + " / " + (props.store.data()!.job.total ?? "—")
              })}
        </StatusMessage>
      </Show>
      <Show when={!props.store.error() && props.store.data()?.job.phase === "failed"}>
        <StatusMessage source="network-failed" level="error">
          {props.text(props.store.data()!.job.error!)} {props.text("failed")}
        </StatusMessage>
      </Show>
      <Show when={!props.store.error() && props.store.data()?.job.phase === "cancelled"}>
        <StatusMessage source="network-cancelled" level="info">
          {props.text("cancelled")}
        </StatusMessage>
      </Show>
      <Show
        when={!props.store.error() && ["succeeded", "partial"].includes(props.store.data()?.job.phase ?? "")}
      >
        <StatusMessage
          source="network-completed"
          level={props.store.data()!.job.phase === "partial" ? "warning" : "success"}
        >
          {props.text(props.store.data()!.job.phase === "partial" ? "partial" : "done", {
            newFlavors: props.store.data()!.job.newFlavors,
            newVendors: props.store.data()!.job.newVendors,
            stored: props.store.data()!.count,
            curves: props.store.data()!.job.updatedStatistics
          })}
          <Show when={props.store.data()!.job.skippedEntries > 0}>
            {" "}
            {props.text("entriesSkipped", { count: props.store.data()!.job.skippedEntries })}
          </Show>
          <Show when={props.store.data()!.job.skippedStatistics > 0}>
            {" "}
            {props.text("statisticsSkipped", { count: props.store.data()!.job.skippedStatistics })}
          </Show>
          <Show when={props.store.data()!.job.unmatchedIngredients > 0}>
            {" "}
            {props.text("unmatchedIngredients", { count: props.store.data()!.job.unmatchedIngredients })}
          </Show>
        </StatusMessage>
      </Show>
      <Show when={!props.store.error() && props.store.saved()}>
        <StatusMessage source="network-saved" level="success">
          {props.text("saved")}
        </StatusMessage>
      </Show>
    </>
  );
}
