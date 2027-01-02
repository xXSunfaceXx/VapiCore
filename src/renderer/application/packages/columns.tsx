import { Icon } from "../../components/Icon";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import { NumericInput } from "../../components/NumericInput";
import { createMemo, Show } from "solid-js";
import type { TableColumn } from "../../components/DataTable";
import type { PackageContext } from "../../../shared/application/packages-contract";
import type { WorkflowText } from "../text";
import type { PackageDraft } from "./model";

export function packageColumns(options: {
  text: WorkflowText;
  rows: () => readonly PackageDraft[];
  context: () => Pick<PackageContext, "storage"> | null;
  valid: (row: PackageDraft) => boolean;
  update: (id: string, patch: Partial<PackageDraft>) => void;
  disabled: () => boolean;
  actionsDisabled: () => boolean;
  remove: (row: PackageDraft) => void;
}): TableColumn<PackageDraft>[] {
  const storageById = createMemo(
    () => new Map(options.context()?.storage.containers.map((container) => [container.id, container]))
  );
  const containerFor = (row: PackageDraft) => storageById().get(row.storage_container_id ?? "");
  const amount = (row: PackageDraft, field: "capacityInput" | "remainingInput") => (
    <NumericInput
      data-package-field={field}
      data-package-id={row.id}
      type="text"
      inputmode="decimal"
      min={0}
      aria-label={options.text(field === "capacityInput" ? "ui.packages.capacity" : "ui.packages.remaining")}
      aria-invalid={!options.valid(row)}
      title={row[field]}
      value={row[field]}
      disabled={options.disabled()}
      onInput={(event) => options.update(row.id, { [field]: event.currentTarget.value })}
    />
  );
  return [
    {
      id: "name",
      label: options.text("ui.packages.name"),
      weight: 18,
      value: (row) =>
        row.label || options.text("ui.packages.entryLabel", { index: options.rows().indexOf(row) + 1 }),
      content: (row) => (
        <input
          data-package-name={row.id}
          aria-label={options.text("ui.packages.name")}
          maxlength={24}
          value={row.label}
          placeholder={options.text("ui.packages.entryLabel", { index: options.rows().indexOf(row) + 1 })}
          title={row.label}
          disabled={options.disabled()}
          onInput={(event) => options.update(row.id, { label: event.currentTarget.value })}
        />
      )
    },
    {
      id: "remaining",
      label: options.text("ui.packages.remainingShort"),
      weight: 12,
      value: (row) => row.remainingInput,
      sortValue: (row) => Number(row.remainingInput.replace(",", ".")),
      content: (row) => amount(row, "remainingInput")
    },
    {
      id: "capacity",
      label: options.text("ui.packages.capacityShort"),
      weight: 12,
      value: (row) => row.capacityInput,
      sortValue: (row) => Number(row.capacityInput.replace(",", ".")),
      content: (row) => amount(row, "capacityInput")
    },
    {
      id: "storage",
      label: options.text("ui.storageManager.container"),
      weight: 21,
      value: (row) => {
        const container = containerFor(row);
        return container
          ? [container.code, container.name].filter(Boolean).join(" · ")
          : row.storage_container_id || "—";
      },
      content: (row) => (
        <StorageSelect
          containers={options.context()?.storage.containers ?? []}
          data-package-storage={row.id}
          aria-label={options.text("ui.storageManager.container")}
          value={row.storage_container_id ?? ""}
          disabled={options.disabled()}
          onChange={(event) =>
            options.update(row.id, {
              storage_container_id: event.currentTarget.value || null,
              storage_position: null
            })
          }
        >
          <option value="">{options.text("ui.storageManager.noContainer")}</option>
          <Show when={row.storage_container_id && !containerFor(row)}>
            <option value={row.storage_container_id!}>{row.storage_container_id}</option>
          </Show>
        </StorageSelect>
      )
    },
    {
      id: "position",
      label: options.text("ui.storageManager.position"),
      weight: 11,
      value: (row) => row.storage_position ?? "",
      content: (row) => (
        <input
          data-package-position={row.id}
          aria-label={options.text("ui.storageManager.position")}
          maxlength={6}
          value={row.storage_position ?? ""}
          placeholder={STORAGE_POSITION_EXAMPLE}
          title={row.storage_position ?? ""}
          disabled={options.disabled() || !row.storage_container_id}
          onInput={(event) => {
            const value = event.currentTarget.value
              .toUpperCase()
              .replace(/[^\p{L}\p{N}-]/gu, "")
              .slice(0, 6);
            event.currentTarget.value = value;
            options.update(row.id, { storage_position: value || null });
          }}
        />
      )
    },
    {
      id: "delete",
      compactWidth: 28,
      sortable: false,
      label: "",
      weight: 14,
      value: () => "",
      content: (row) => (
        <button
          type="button"
          class="storage-remove"
          aria-label={options.text("ui.packages.deleteAction")}
          disabled={options.actionsDisabled()}
          onClick={() => options.remove(row)}
        >
          <Icon name="close" class="button-cross" />
        </button>
      )
    }
  ];
}
