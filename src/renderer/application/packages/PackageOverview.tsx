import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { createEffect, createMemo, createSignal, Show } from "solid-js";
import type { PackageEntry } from "../../../shared/application/packages-contract";
import type { StorageContainerRow } from "../../../shared/types";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { StorageBadge } from "../../components/StorageBadge";
import { TablePagination } from "../../components/TablePagination";
import { formatDecimal } from "../../format-number";
import type { LabelKey, Language } from "../../labels";
import { describeStorage } from "../storage/presentation";
import type { WorkflowText } from "../text";

export function PackageOverview(props: {
  packages: readonly PackageEntry[];
  batchCodes?: Record<string, string>;
  storage: readonly StorageContainerRow[];
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
}) {
  const [page, setPage] = createSignal(0);
  createEffect(() =>
    setPage((current) =>
      Math.min(current, Math.max(0, Math.ceil(props.packages.length / DRAWER_PAGE_SIZE) - 1))
    )
  );
  const rows = createMemo(() =>
    props.packages.slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)
  );
  const containers = createMemo(() => new Map(props.storage.map((container) => [container.id, container])));
  const locations = createMemo(
    () => new Map(rows().map((row) => [row.id, describeStorage(row, containers())]))
  );
  const name = (row: PackageEntry) => row.label || "—";
  const active = createMemo(() => props.packages.find((row) => row.remaining_ml > 0)?.id);
  const number = (value: number, precision = 3) => formatDecimal(value, props.language, precision);
  const total = createMemo(() =>
    props.packages.length > 1
      ? {
          name: props.workflow("ui.packages.totalStock"),
          remaining: number(props.packages.reduce((sum, row) => sum + row.remaining_ml, 0))
        }
      : undefined
  );
  const columns = createMemo<TableColumn<PackageEntry>[]>(() => [
    {
      id: "active",
      sortable: false,
      label: "",
      compactWidth: 24,
      weight: 1,
      value: (row) => (row.id === active() ? props.workflow("packageActive") : ""),
      content: (row) => (
        <Show when={row.id === active()}>
          <span
            class="package-active-dot"
            role="img"
            aria-label={props.workflow("packageActive")}
            title={props.workflow("packageActive")}
          />
        </Show>
      )
    },
    {
      id: "name",
      sortable: false,
      label: props.workflow("ui.packages.name"),
      weight: 42,
      value: name,
      title: (row) => [name(row), props.batchCodes?.[row.id]].filter(Boolean).join(" · ")
    },
    {
      id: "storage",
      sortable: false,
      label: props.workflow("ui.storageManager.storage"),
      weight: 27,
      value: (row) => locations().get(row.id)!.text || "—",
      title: (row) => locations().get(row.id)!.title,
      content: (row) => <StorageBadge location={locations().get(row.id)!} />
    },
    {
      id: "remaining",
      sortable: false,
      label: props.workflow("ui.ingredient.stockMl"),
      weight: 31,
      value: (row) => number(row.remaining_ml),
      title: (row) =>
        `${number(row.remaining_ml, 6)} ml\n${props.workflow("ui.packages.capacity")} · ${number(row.capacity_ml, 6)}`
    }
  ]);
  return (
    <section class="package-overview">
      <h3>{props.workflow("ui.liquids.packages")}</h3>
      <DataTable
        label={props.workflow("ui.liquids.packages")}
        rows={rows()}
        columns={columns()}
        rowId={(row) => row.id}
        text={props.text}
        language={props.language}
        summary={total()}
        emptyText={props.workflow("ui.packages.empty")}
      />
      <Show when={props.packages.length > DRAWER_PAGE_SIZE}>
        <TablePagination
          total={props.packages.length}
          page={page()}
          pageSize={DRAWER_PAGE_SIZE}
          onPage={setPage}
          text={props.text}
        />
      </Show>
    </section>
  );
}
