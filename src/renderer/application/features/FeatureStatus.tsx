import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import type { FeatureStore } from "./store";
import type { FeatureText } from "./text";

export function FeatureStatus(props: {
  store: FeatureStore;
  text: FeatureText;
  workflow: WorkflowText;
  quietLoading?: boolean;
}) {
  const confirmation = () => props.store.confirmation();
  const recipe = () => confirmation()?.key === "recipePackageManagementEnabled";
  return (
    <>
      <Show when={confirmation() && !props.store.pending()}>
        <StatusMessage
          decision
          source="feature-confirm"
          level="warning"
          actions={[
            {
              id: "cancel",
              label: props.workflow("ui.actions.cancel"),
              disabled: props.store.busy(),
              run: props.store.cancel
            },
            {
              id: "collapse",
              label: props.text("packageManagementDisableAction"),
              danger: true,
              disabled: props.store.busy() || props.store.blocked(),
              run: () => void props.store.confirm()
            }
          ]}
        >
          {props.text(recipe() ? "recipePackageManagementDisableConfirm" : "packageManagementDisableConfirm")}{" "}
          {props.text(recipe() ? "recipePackageManagementDisableDetail" : "packageManagementDisableDetail")}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy() && !props.quietLoading}>
        <StatusMessage source="feature-loading" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="feature-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[
            { id: "retry", label: props.workflow("ui.common.retry"), run: () => void props.store.retry() }
          ]}
        >
          {props.store.pending() && props.store.error() !== "LOCATION_WRITE_FAILED"
            ? props.workflow("metadataPending")
            : props.store.error() === "PACKAGE_STOCK_TOO_LARGE"
              ? props.text("stockTooLarge")
              : errorText(props.store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={props.store.refreshFailed()}>
        <StatusMessage
          source="feature-refresh"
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
      <Show
        when={
          props.store.saved() && !props.store.refreshFailed() && !props.store.error() && !props.store.active()
        }
      >
        <StatusMessage source="feature-saved" level="success">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
    </>
  );
}
