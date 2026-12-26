import { saveConfirmation } from "../../components/SaveButton";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import { NumericMetadataFields } from "../metadata/NumericMetadataFields";
import { parseBulkDecimal } from "../metadata/model";
import { createEffect, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { Language, LabelKey } from "../../labels";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import { normalizeStoragePosition } from "../metadata/model";
import { createShoppingDetailsStore } from "./details-store";
import "./details.css";
export function ShoppingDetailsPanel(props: {
  bridge: ProfileBridge;
  id: string;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onReady: (value: boolean) => void;
  onCommitted: () => Promise<void>;
}) {
  const store = createShoppingDetailsStore(
    untrack(() => props.bridge),
    untrack(() => props.id),
    () => props.onCommitted()
  );
  onMount(() => void store.load());
  createEffect(() => props.onDirty(store.dirty() || store.pending() !== null));
  createEffect(() => props.onBusy(store.busy() || store.pending() !== null));
  createEffect(() => props.onReady(store.ready()));
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onReady(false);
  });
  return (
    <StatusForm
      id="shopping-details-editor"
      class="drawer-form shopping-details"
      errorText={props.workflow("invalidFields")}
      onSubmit={(event) => void store.save(saveConfirmation(event))}
    >
      <Show when={store.draft()}>
        {(draft) => (
          <fieldset class="shopping-detail-fields detail-fields-grid" disabled={store.locked()}>
            <label class="detail-wide">
              {props.workflow("ui.table.name")}
              <input
                name="name"
                placeholder={props.workflow("flavorNameExample")}
                required
                maxLength={220}
                value={draft().name}
                onInput={(event) => store.update({ name: event.currentTarget.value })}
              />
            </label>
            <label class="detail-wide">
              {props.workflow("ui.table.manufacturer")}
              <input
                name="manufacturer"
                placeholder="FA"
                required
                maxLength={220}
                value={draft().manufacturer}
                onInput={(event) => store.update({ manufacturer: event.currentTarget.value })}
              />
            </label>
            <label class="detail-wide">
              {props.workflow("ui.shopping.shopUrl")}
              <input
                name="shopUrl"
                placeholder="https://shop.example/…"
                type="url"
                maxLength={2000}
                value={draft().shopUrl}
                onInput={(event) => store.update({ shopUrl: event.currentTarget.value })}
              />
            </label>
            <div class="detail-wide">
              <NumericMetadataFields
                draft={{
                  action: "price",
                  purchaseCost: draft().purchaseCost,
                  purchaseVolumeMl: draft().purchaseVolumeMl
                }}
                currency={store.snapshot()!.currency}
                language={props.language}
                disabled={store.locked()}
                text={props.workflow}
                unitPrice={parseBulkDecimal(draft().costPerMl)}
                onChange={(value) => {
                  if (value.action === "price")
                    store.update({
                      purchaseCost: value.purchaseCost,
                      purchaseVolumeMl: value.purchaseVolumeMl
                    });
                }}
              />
            </div>
            <label>
              {props.workflow("ui.storageManager.position")}
              <input
                name="storagePosition"
                maxLength={6}
                disabled={!store.snapshot()?.storageEditable || !draft().storageContainerId}
                value={draft().storagePosition}
                placeholder={STORAGE_POSITION_EXAMPLE}
                onInput={(event) =>
                  store.update({ storagePosition: normalizeStoragePosition(event.currentTarget.value) })
                }
              />
            </label>
            <label>
              {props.workflow("ui.storageManager.container")}
              <StorageSelect
                containers={store.snapshot()?.storage.containers ?? []}
                name="storageContainerId"
                disabled={!store.snapshot()?.storageEditable}
                value={draft().storageContainerId}
                onChange={(event) =>
                  store.update({
                    storageContainerId: event.currentTarget.value,
                    storagePosition: event.currentTarget.value ? draft().storagePosition : ""
                  })
                }
              >
                <option value="">{props.workflow("ui.storageManager.noContainer")}</option>
                <Show
                  when={
                    draft().storageContainerId &&
                    !store
                      .snapshot()
                      ?.storage.containers.some((entry) => entry.id === draft().storageContainerId)
                  }
                >
                  <option value={draft().storageContainerId}>
                    {props.workflow("ui.filter.storageMissing")}
                  </option>
                </Show>
              </StorageSelect>
            </label>
          </fieldset>
        )}
      </Show>
      <Show when={store.snapshot() && !store.snapshot()!.storageEditable}>
        <StatusMessage source="shopping-managed-storage" level="info">
          {props.workflow("bulkStorageManaged")}
        </StatusMessage>
      </Show>
      <Show when={store.busy()}>
        <StatusMessage source="shopping-details-busy" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.invalid()}>
        <StatusMessage source="shopping-details-invalid" level="error">
          {props.workflow("invalidFields")}
        </StatusMessage>
      </Show>
      <Show when={store.error() && !store.busy()}>
        <StatusMessage
          source="shopping-details-error"
          active={Boolean(store.pending())}
          level="error"
          actions={[
            ...(store.pending() || !store.snapshot()
              ? [{ id: "retry", label: props.workflow("ui.common.retry"), run: () => void store.retry() }]
              : [{ id: "reload", label: props.workflow("refresh"), run: store.requestReload }])
          ]}
        >
          {store.pending() && store.error() !== "LOCATION_WRITE_FAILED"
            ? props.workflow("metadataPending")
            : errorText(store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={store.reloadRequested()}>
        <StatusMessage
          source="shopping-details-reload"
          level="warning"
          decision
          actions={[
            { id: "keep", label: props.text("keep"), run: store.cancelReload },
            { id: "reload", label: props.text("discard"), run: () => void store.confirmReload() }
          ]}
        >
          {props.text("unsaved")}
        </StatusMessage>
      </Show>
      <Show when={store.refreshFailed()}>
        <StatusMessage
          source="shopping-details-refresh"
          active
          level="warning"
          actions={[{ id: "refresh", label: props.workflow("refresh"), run: () => void store.refresh() }]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={store.saved() && !store.refreshFailed()}>
        <StatusMessage source="shopping-details-saved" level="success">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}
