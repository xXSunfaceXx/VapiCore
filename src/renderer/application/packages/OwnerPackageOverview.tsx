import { createMemo, Show, untrack } from "solid-js";
import type { PackageOwner } from "../../../shared/application/packages-contract";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { LabelKey, Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import { storageOptionLabel } from "../storage/StorageOptions";
import { storageBadgeColors } from "../storage/presentation";
import { PackageOverview } from "./PackageOverview";
import { createPackageOverviewStore } from "./overview-store";

export function OwnerPackageOverview(props: {
  bridge: Pick<ProfileBridge, "getPackageContext">;
  owner: PackageOwner;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
}) {
  const store = createPackageOverviewStore(
    untrack(() => props.bridge),
    () => props.owner
  );
  const assignedContainer = createMemo(() => {
    const context = store.context();
    if (!context || context.packages.length || !context.owner.defaultContainerId) return undefined;
    return context.storage.containers.find((container) => container.id === context.owner.defaultContainerId);
  });
  return (
    <>
      <Show when={store.context()}>
        {(context) => (
          <PackageOverview
            packages={context().packages}
            batchCodes={context().batchCodes}
            storage={context().storage.containers}
            language={props.language}
            text={props.text}
            workflow={props.workflow}
          />
        )}
      </Show>
      <Show when={assignedContainer()}>
        {(container) => (
          <div class="field-summary">
            <span>{props.workflow("ui.storageManager.storage")}</span>
            <span class="storage-badge" style={storageBadgeColors(container().color, container().text_color)}>
              {storageOptionLabel(container())}
            </span>
          </div>
        )}
      </Show>
      <Show when={store.loading()}>
        <StatusMessage source="package-overview-loading" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.error()}>
        <StatusMessage
          source="package-overview-error"
          level="error"
          actions={[{ id: "retry", label: props.workflow("ui.common.retry"), run: () => void store.retry() }]}
        >
          {errorText(store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
    </>
  );
}
