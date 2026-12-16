import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { TablePagination } from "../../components/TablePagination";
import { CategorySelect } from "../../components/CategorySelect";
import { categoryLabel } from "../categories";
import { StorageMetadataFields } from "./StorageMetadataFields";
import { NumericMetadataFields } from "./NumericMetadataFields";
import { metadataAllowed } from "./model";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, untrack } from "solid-js";
import type {
  MetadataSelection,
  MetadataAction,
  MetadataContext
} from "../../../shared/application/metadata-contract";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { StarRating } from "../../components/StarRating";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import type { LabelKey, Language } from "../../labels";
import { errorText, type WorkflowText } from "../text";
import { createMetadataStore } from "./store";

export function MetadataPanel(props: {
  bridge: ProfileBridge;
  mount: () => HTMLElement;
  selection: MetadataSelection;
  action: MetadataAction;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onDiscardBlocked?: (blocked: boolean) => void;
  onReady: (value: boolean) => void;
  onCommitted: () => Promise<void>;
  onApplied?: () => void;
}) {
  const store = createMetadataStore(
    untrack(() => props.bridge),
    untrack(() => props.selection),
    untrack(() => props.action),
    () => props.onCommitted()
  );
  const [page, setPage] = createSignal(0);
  const [targetLayout, setTargetLayout] = createSignal(emptyTableLayout());
  const selectedCategories = () => {
    const value = store.patch();
    return value.action === "category" ? value.categories : [];
  };
  const selectedRating = () => {
    const value = store.patch();
    return value.action === "rating" ? value.rating : 0;
  };
  const columns = createMemo<TableColumn<MetadataContext["targets"][number]>[]>(() => [
    ...(props.selection.group === "ingredients"
      ? [
          {
            id: "manufacturer",
            label: props.workflow("ui.table.manufacturer"),
            weight: 25,
            value: (row: MetadataContext["targets"][number]) => row.manufacturer
          }
        ]
      : []),
    { id: "name", label: props.workflow("ui.table.name"), weight: 75, value: (row) => row.name },
    ...(props.action === "stock"
      ? [
          {
            id: "stock",
            label: props.workflow("labels.stashColumns.stock"),
            weight: 30,
            value: (row: MetadataContext["targets"][number]) =>
              new Intl.NumberFormat(props.language, { maximumFractionDigits: 6 }).format(row.stockMl ?? 0) +
              " ml",
            sortValue: (row: MetadataContext["targets"][number]) => row.stockMl ?? 0
          }
        ]
      : [])
  ]);
  const sortedTargets = createMemo(() =>
    sortTableRows(store.context()?.targets ?? [], columns(), targetLayout().sort, props.language)
  );
  onMount(() => void store.load());
  createEffect(() => props.onDirty(store.dirty()));
  createEffect(() => props.onBusy(store.busy()));
  createEffect(() => props.onDiscardBlocked?.(store.pending() !== null));
  createEffect(() => props.onReady(store.ready()));
  createEffect(() => {
    if (
      props.action === "price" &&
      store.saved() &&
      !store.busy() &&
      !store.dirty() &&
      !store.refreshFailed() &&
      !store.error()
    )
      props.onApplied?.();
  });
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onDiscardBlocked?.(false);
    props.onReady(false);
  });
  return (
    <StatusForm
      id="metadata-editor"
      class="drawer-form metadata-panel"
      errorText={props.workflow("invalidFields")}
      onSubmit={() => {
        if (store.ready()) void store.save();
      }}
    >
      <Show when={store.context()}>
        {(context) => (
          <>
            <Show when={props.action === "category"}>
              <fieldset class="metadata-category-choices" disabled={store.locked()}>
                <legend>{props.workflow("ui.bulkEdit.categoryAction")}</legend>
                <p class="field-hint">{props.workflow("ui.bulkEdit.categoryHint")}</p>
                <CategorySelect
                  label={props.workflow("ui.ingredient.category")}
                  placeholder={props.workflow("ui.recipe.categoryPlaceholder")}
                  searchLabel={props.text("search")}
                  emptyLabel={props.text("empty")}
                  categories={context().catalog.entries}
                  selected={selectedCategories()}
                  categoryLabel={(category) => categoryLabel(category, props.language)}
                  disabled={store.locked()}
                  mount={props.mount}
                  onChange={(categories) => store.update({ action: "category", categories })}
                />
              </fieldset>
            </Show>
            <Show when={props.action === "rating"}>
              <StarRating
                tone={props.selection.group === "ingredients" ? "ingredient" : "recipe"}
                label={props.workflow("ui.bulkEdit.ratingAction")}
                value={selectedRating()}
                disabled={store.locked()}
                onChange={(rating) => store.update({ action: "rating", rating })}
              />
            </Show>
            <NumericMetadataFields
              draft={store.patch()}
              currency={context().currency}
              language={props.language}
              disabled={store.locked() || !metadataAllowed(context(), props.action)}
              text={props.workflow}
              onChange={store.update}
            />
            <Show when={props.action === "stock" && !context().stockEditable}>
              <StatusMessage level="warning" source="bulk-package-managed">
                {props.workflow("bulkPackageManaged")}
              </StatusMessage>
            </Show>
            <Show
              when={
                store.patch().action === "storage"
                  ? (store.patch() as Extract<ReturnType<typeof store.patch>, { action: "storage" }>)
                  : null
              }
            >
              {(draft) => (
                <StorageMetadataFields
                  draft={draft()}
                  context={context()}
                  disabled={store.locked() || !context().storageEditable}
                  language={props.language}
                  text={props.text}
                  workflow={props.workflow}
                  onChange={store.update}
                />
              )}
            </Show>
            <Show when={props.action !== "storage"}>
              <details class="metadata-targets">
                <summary>
                  {props.workflow("ui.bulkEdit.selectedCount", { count: context().targets.length })}
                </summary>
                <DataTable
                  label={props.workflow("ui.bulkEdit.selectedCount", { count: context().targets.length })}
                  rows={sortedTargets().slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)}
                  layout={targetLayout()}
                  onLayout={(next) => {
                    if (
                      next.sort?.id !== targetLayout().sort?.id ||
                      next.sort?.direction !== targetLayout().sort?.direction
                    )
                      setPage(0);
                    setTargetLayout(next);
                  }}
                  columns={columns()}
                  rowId={(row) => row.id}
                  language={props.language}
                  text={props.text}
                />
                <Show when={context().targets.length > DRAWER_PAGE_SIZE}>
                  <TablePagination
                    total={context().targets.length}
                    page={page()}
                    pageSize={DRAWER_PAGE_SIZE}
                    onPage={setPage}
                    text={props.text}
                  />
                </Show>
              </details>
            </Show>
          </>
        )}
      </Show>
      <Show when={props.action === "storage" && store.context() && !store.context()!.storageEditable}>
        <StatusMessage level="warning" source="bulk-storage-managed">
          {props.workflow("bulkStorageManaged")}
        </StatusMessage>
      </Show>
      <Show when={store.storageChanged()}>
        <StatusMessage level="warning" source="bulk-storage-changed">
          {props.workflow("storageChanged")}
        </StatusMessage>
      </Show>
      <Show when={store.busy()}>
        <StatusMessage level="info" source="metadata-loading" active>
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.error()}>
        {(code) => (
          <StatusMessage
            level="error"
            source="metadata-error"
            active={Boolean(store.pending())}
            actions={
              store.pending()
                ? []
                : [
                    {
                      id: "reload",
                      label: props.workflow("refresh"),
                      run: () => void store.load(),
                      disabled: store.busy()
                    }
                  ]
            }
          >
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.pending() && !store.busy()}>
        <StatusMessage level="warning" source="metadata-pending" active>
          {props.workflow("metadataPending")}
        </StatusMessage>
      </Show>
      <Show when={store.categoriesChanged()}>
        <StatusMessage level="warning" source="metadata-categories">
          {props.workflow("ui.bulkEdit.categoriesChanged")}
        </StatusMessage>
      </Show>
      <Show when={store.saved() && !store.refreshFailed()}>
        <StatusMessage level="success" source="metadata-result">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
      <Show when={store.refreshFailed()}>
        <StatusMessage
          level="warning"
          source="metadata-refresh"
          actions={[
            {
              id: "reload",
              label: props.workflow("refresh"),
              run: () => void store.refresh(),
              disabled: store.busy()
            }
          ]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}
