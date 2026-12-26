import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import { TablePagination } from "../../components/TablePagination";
import { createMemo, createSignal, Show } from "solid-js";
import type { MetadataContext } from "../../../shared/application/metadata-contract";
import type { LabelKey, Language } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { normalizeStoragePosition, type MetadataDraft } from "./model";
import type { WorkflowText } from "../text";
type Draft = Extract<MetadataDraft, { action: "storage" }>;
export function StorageMetadataFields(props: {
  draft: Draft;
  context: MetadataContext;
  disabled: boolean;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onChange: (draft: Draft) => void;
}) {
  const [page, setPage] = createSignal(0);
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const positions = createMemo(() => new Map(props.draft.positions.map((row) => [row.id, row.position])));
  const position = (id: string) => positions().get(id) ?? "";
  const columns = createMemo<TableColumn<MetadataContext["targets"][number]>[]>(() => [
    {
      id: "name",
      label: props.workflow("ui.table.name"),
      weight: 70,
      value: (row) => [row.manufacturer, row.name].filter(Boolean).join(" - ")
    },
    {
      id: "position",
      label: props.workflow("ui.storageManager.position"),
      weight: 30,
      value: (row) => position(row.id),
      content: (row) => (
        <input
          class="bulk-position-input"
          data-storage-target={row.id}
          aria-label={props.workflow("ui.bulkEdit.storagePositionFor", { name: row.name })}
          maxlength={6}
          disabled={props.disabled || !props.draft.containerId}
          value={position(row.id)}
          placeholder={STORAGE_POSITION_EXAMPLE}
          onInput={(event) => {
            const value = normalizeStoragePosition(event.currentTarget.value);
            event.currentTarget.value = value;
            props.onChange({
              ...props.draft,
              positions: props.draft.positions.map((target) =>
                target.id === row.id ? { ...target, position: value } : target
              )
            });
          }}
        />
      )
    }
  ]);
  const rows = createMemo(() =>
    sortTableRows(props.context.targets, columns(), layout().sort, props.language)
  );
  return (
    <section class="bulk-storage-fields">
      <label class="bulk-storage-select">
        {props.workflow("ui.storageManager.container")}
        <StorageSelect
          containers={props.context.storage.containers}
          name="bulk-storage-container"
          disabled={props.disabled}
          value={props.draft.containerId ?? (props.draft.containerId === null ? "" : "__unset__")}
          onChange={(event) =>
            props.onChange({
              ...props.draft,
              containerId: event.currentTarget.value || null
            })
          }
        >
          <option value="__unset__" disabled>
            {props.workflow("ui.bulkEdit.storageSelectPlaceholder")}
          </option>
          <option value="">{props.workflow("ui.storageManager.noContainer")}</option>
        </StorageSelect>
      </label>
      <DataTable
        label={props.workflow("ui.bulkEdit.storageListLabel")}
        rows={rows().slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)}
        columns={
          props.draft.keepPackagePositions ? columns().filter((column) => column.id === "name") : columns()
        }
        layout={layout()}
        onLayout={(next) => {
          if (next.sort?.id !== layout().sort?.id || next.sort?.direction !== layout().sort?.direction)
            setPage(0);
          setLayout(next);
        }}
        rowId={(row) => row.id}
        language={props.language}
        text={props.text}
      />
      <Show when={rows().length > DRAWER_PAGE_SIZE}>
        <TablePagination
          total={rows().length}
          page={page()}
          pageSize={DRAWER_PAGE_SIZE}
          onPage={setPage}
          text={props.text}
        />
      </Show>
      <p class="field-hint">
        {props.workflow(
          props.draft.keepPackagePositions ? "ui.bulkEdit.packageStorageHint" : "ui.bulkEdit.storageHint"
        )}
      </p>
    </section>
  );
}
