import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import type { ExchangePreview } from "../../../shared/application/exchange-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TablePagination } from "../../components/TablePagination";
import { messages, type Language } from "../../labels";
import { importTemplateText, type ImportTemplateTextKey } from "../import-templates/text";

export function TemplateStoragePreview(props: { preview: ExchangePreview; language: Language }) {
  const text = (key: ImportTemplateTextKey, values: Record<string, string | number> = {}) =>
    importTemplateText(props.language)(key, values);
  const rows = () => props.preview.storagePlan ?? [];
  const [page, setPage] = createSignal(0);
  createEffect(
    on(
      () => props.preview.revision,
      () => setPage(0)
    )
  );
  type Row = NonNullable<ExchangePreview["storagePlan"]>[number];
  const columns = createMemo<TableColumn<Row>[]>(() => [
    { id: "name", label: text("headerContainerName"), value: (row) => row.name, weight: 2, sortable: false },
    { id: "code", label: text("storageCode"), value: (row) => row.code, weight: 1, sortable: false },
    {
      id: "status",
      label: text("storageAssignment"),
      value: (row) => text(row.status === "new" ? "storageNew" : "storageExisting"),
      weight: 2,
      sortable: false
    },
    {
      id: "count",
      label: text("storageIngredients"),
      value: (row) => row.ingredientCount,
      weight: 1,
      sortable: false
    }
  ]);
  return (
    <>
      <Show when={rows().length > 0}>
        <section data-template-storage-preview>
          <h4>{text("storagePreviewTitle")}</h4>
          <p>{text("storagePreviewHint")}</p>
          <DataTable
            rows={rows().slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)}
            columns={columns()}
            rowId={(row) => row.code}
            language={props.language}
            text={(key) => messages[props.language][key]}
            label={text("storagePreviewTitle")}
            fixedWidths
          />
          <Show when={rows().length > DRAWER_PAGE_SIZE}>
            <TablePagination
              total={rows().length}
              page={page()}
              pageSize={DRAWER_PAGE_SIZE}
              onPage={setPage}
              text={(key) => messages[props.language][key]}
            />
          </Show>
        </section>
      </Show>
      <Show when={(props.preview.templatePackageCount ?? 0) > 0}>
        <p data-template-package-preview>
          {text("packagePreviewHint", { count: props.preview.templatePackageCount! })}
        </p>
      </Show>
    </>
  );
}
