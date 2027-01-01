import { saveConfirmation } from "../../components/SaveButton";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import { europeanDateLocale } from "../../../shared/language";
import { NumericInput } from "../../components/NumericInput";
import { HtmlNotePanel, RichNoteEditor } from "../../components/RichNote";
import { PackageOverview } from "../packages/PackageOverview";
import { formatCalculation } from "../../format-number";
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, untrack } from "solid-js";
import { BatchDetails } from "../labels/batches";
import type { LabelEntry } from "../labels/entry";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { readLiquidComposition } from "../../../shared/liquid-inventory";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { BackArrow } from "../../components/Icon";
import type { LabelKey, Language } from "../../labels";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { errorText, type WorkflowText } from "../text";
import { normalizeStoragePosition } from "../metadata/model";
import { createLiquidDetailsStore } from "./store";
import "./liquids.css";

export function LiquidDetailsPanel(props: {
  onLabel?: (entry: LabelEntry) => void;
  bridge: ProfileBridge;
  id: string;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onReady: (value: boolean) => void;
  onHtmlMode?: (value: boolean) => void;
  onCommitted: () => Promise<void>;
}) {
  const [htmlMode, setHtmlMode] = createSignal(false);
  let noteField!: HTMLDivElement;
  const revealInvalidDetails = (element: HTMLDivElement) => {
    const onInvalid = () => {
      if (!htmlMode()) return;
      setHtmlMode(false);
      const field = element.querySelector<HTMLElement>("input:invalid,select:invalid,textarea:invalid");
      queueMicrotask(() => {
        if (field?.isConnected && !untrack(htmlMode)) field.focus({ preventScroll: true });
      });
    };
    element.addEventListener("invalid", onInvalid, true);
    onCleanup(() => element.removeEventListener("invalid", onInvalid, true));
  };
  const store = createLiquidDetailsStore(
    untrack(() => props.bridge),
    untrack(() => props.id),
    () => props.onCommitted()
  );
  const managed = () => store.snapshot()?.package_management_enabled === true;
  const number = (value: number) => formatCalculation(value, props.language);
  const composition = createMemo(() =>
    readLiquidComposition(store.snapshot()?.liquid.snapshot_json ?? "{}").components.map((row, index) => ({
      ...row,
      id: String(index)
    }))
  );
  const columns = createMemo<TableColumn<ReturnType<typeof composition>[number]>[]>(() => [
    {
      id: "manufacturer",
      label: props.workflow("ui.table.manufacturer"),
      weight: 20,
      minWidth: 76,
      value: (row) => row.manufacturer
    },
    {
      id: "name",
      label: props.workflow("ui.table.name"),
      weight: 50,
      minWidth: 100,
      value: (row) => row.name
    },
    {
      id: "amount",
      label: "ml",
      weight: 20,
      width: 60,
      value: (row) => number(row.amountMl),
      sortValue: (row) => row.amountMl
    }
  ]);
  onMount(() => void store.load());
  createEffect(() => props.onDirty(store.dirty() || store.pending() !== null));
  createEffect(() => props.onBusy(store.busy() || store.pending() !== null));
  createEffect(() => props.onReady(store.ready()));
  createEffect(() => props.onHtmlMode?.(htmlMode()));
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onReady(false);
    props.onHtmlMode?.(false);
  });
  return (
    <StatusForm
      id="liquid-details-editor"
      class="drawer-form liquid-details"
      classList={{ "liquid-html-mode": htmlMode() }}
      errorText={props.workflow("invalidFields")}
      onSubmit={(event) => void store.save(saveConfirmation(event))}
    >
      <Show when={store.draft()}>
        {(draft) => (
          <>
            <div class="liquid-note-details" hidden={htmlMode()} ref={revealInvalidDetails}>
              <fieldset class="liquid-fields detail-fields-grid" disabled={store.locked()}>
                <label class="liquid-wide">
                  {props.workflow("ui.liquids.name")}
                  <input
                    name="name"
                    placeholder={props.workflow("ui.recipe.namePlaceholder")}
                    required
                    maxLength={200}
                    value={draft().name}
                    onInput={(event) => store.update({ name: event.currentTarget.value })}
                  />
                </label>
                <BatchDetails
                  owner={{ kind: "liquid", id: props.id }}
                  batches={store.snapshot()?.liquid.production_batches}
                  language={props.language}
                  onLabel={props.onLabel}
                />
                <Show when={!managed()}>
                  <label>
                    {props.workflow("ui.liquids.stock")}
                    <NumericInput
                      name="stock"
                      min={0}
                      inputmode="decimal"
                      value={draft().stock}
                      onInput={(event) => store.update({ stock: event.currentTarget.value })}
                    />
                  </label>
                </Show>
                <label classList={{ "liquid-days-managed": managed() }}>
                  {props.workflow("ui.liquids.steepDays")}
                  <NumericInput
                    name="days"
                    min={0}
                    max={3650}
                    inputmode="numeric"
                    value={draft().days}
                    onInput={(event) => store.update({ days: event.currentTarget.value })}
                  />
                </label>
                <label class="liquid-wide">
                  {props.workflow("ui.liquids.steepStart")}
                  <input
                    name="started"
                    type="datetime-local"
                    lang={europeanDateLocale(props.language)}
                    value={draft().started}
                    onInput={(event) => store.update({ started: event.currentTarget.value })}
                  />
                </label>
                <Show
                  when={!managed()}
                  fallback={
                    <div class="liquid-wide">
                      <PackageOverview
                        packages={store.snapshot()?.packages ?? []}
                        storage={store.storage()}
                        text={props.text}
                        workflow={props.workflow}
                        language={props.language}
                      />
                    </div>
                  }
                >
                  <label>
                    {props.workflow("ui.liquids.storage")}
                    <StorageSelect
                      containers={store.storage()}
                      name="container"
                      value={draft().container}
                      onChange={(event) =>
                        store.update({
                          container: event.currentTarget.value,
                          position: event.currentTarget.value ? draft().position : ""
                        })
                      }
                    >
                      <option value="">{props.workflow("ui.storageManager.noContainer")}</option>
                      <Show
                        when={
                          draft().container &&
                          !store.storage().some((container) => container.id === draft().container)
                        }
                      >
                        <option value={draft().container}>
                          {props.workflow("ui.filter.storageMissing")}
                        </option>
                      </Show>
                    </StorageSelect>
                  </label>
                  <label>
                    {props.workflow("ui.storageManager.position")}
                    <input
                      name="position"
                      maxLength={6}
                      disabled={!draft().container}
                      value={draft().position}
                      placeholder={STORAGE_POSITION_EXAMPLE}
                      onInput={(event) =>
                        store.update({ position: normalizeStoragePosition(event.currentTarget.value) })
                      }
                    />
                  </label>
                </Show>
                <div class="liquid-wide" ref={noteField}>
                  <span>{props.workflow("ui.liquids.notes")}</span>
                  <RichNoteEditor
                    name="notes"
                    label={props.workflow("ui.liquids.notes")}
                    text={props.workflow}
                    maxLength={20000}
                    disabled={store.locked()}
                    value={draft().notes}
                    onHtml={() => {
                      if (!store.locked()) setHtmlMode(true);
                    }}
                    onChange={(notes) => store.update({ notes })}
                  />
                </div>
              </fieldset>
              <Show when={store.snapshot()?.liquid.snapshot_known === 1}>
                <h3>{props.workflow("ui.liquids.composition")}</h3>
                <DataTable
                  fitColumnHeaders
                  label={props.workflow("ui.liquids.composition")}
                  rows={composition()}
                  columns={columns()}
                  rowId={(row) => row.id}
                  text={props.text}
                  language={props.language}
                />
              </Show>
            </div>
            <Show when={htmlMode()}>
              <div class="liquid-html-notes">
                <header>
                  <button
                    type="button"
                    class="icon-button"
                    data-liquid-notes-back
                    aria-label={props.workflow("ui.setup.backAction")}
                    title={props.workflow("ui.setup.backAction")}
                    disabled={store.locked()}
                    onClick={() => {
                      if (store.locked()) return;
                      setHtmlMode(false);
                      noteField
                        .querySelector<HTMLElement>("[data-note-field]")
                        ?.focus({ preventScroll: true });
                    }}
                  >
                    <BackArrow />
                  </button>
                </header>
                <HtmlNotePanel
                  name="notes"
                  label={props.workflow("ui.liquids.notes")}
                  text={props.workflow}
                  maxLength={20000}
                  disabled={store.locked()}
                  value={draft().notes}
                  onChange={(notes) => store.update({ notes })}
                />
              </div>
            </Show>
          </>
        )}
      </Show>
      <Show when={store.snapshot()?.liquid.snapshot_known === 0}>
        <StatusMessage source="liquid-snapshot" level="warning">
          {props.workflow("ui.liquids.unknownSnapshot")}
        </StatusMessage>
      </Show>
      <Show when={store.busy()}>
        <StatusMessage source="liquid-busy" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.invalid()}>
        <StatusMessage source="liquid-invalid" level="error">
          {props.workflow("invalidFields")}
        </StatusMessage>
      </Show>
      <Show when={store.error() && !store.busy()}>
        <StatusMessage
          source="liquid-error"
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
          source="liquid-reload"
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
          source="liquid-refresh"
          active
          level="warning"
          actions={[{ id: "refresh", label: props.workflow("refresh"), run: () => void store.refresh() }]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={store.saved() && !store.refreshFailed()}>
        <StatusMessage source="liquid-saved" level="success">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}
