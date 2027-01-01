import { For, Show } from "solid-js";
import type { ProductionBatch } from "../../../shared/types";
import type { MenuAction } from "../../components/ContextMenu";
import type { TableColumn } from "../../components/DataTable";
import { Icon } from "../../components/Icon";
import { formatDate } from "../../format-date";
import { formatDecimal } from "../../format-number";
import { messages, type LabelKey, type Language } from "../../labels";
import { listColumnSizes } from "../lists/column-sizes";
import type { LabelEntry } from "./entry";
import "./batches.css";

type BatchOwner = { production_batches?: readonly ProductionBatch[] };
type Text = (key: LabelKey) => string;

export function labelMenu(
  entry: LabelEntry,
  text: Text,
  onLabel: ((entry: LabelEntry) => void) | undefined,
  blocked: boolean
): MenuAction[] {
  if (!onLabel || blocked) return [];
  return [{ icon: "tabLabels", label: text("createLabel"), run: () => onLabel(entry) }];
}

export const batchSearch = (row: BatchOwner) =>
  row.production_batches?.map((batch) => batch.code).join(" ") ?? "";

export function batchColumn<Row extends BatchOwner>(
  text: Text,
  details: (row: Row) => void,
  emptyTitle = ""
): TableColumn<Row> {
  const display = (row: Row) => {
    const entries = row.production_batches;
    if (!entries?.length) return "—";
    return entries.length === 1 ? entries[0]!.code : `${entries.length} ${text("batches")}`;
  };
  return {
    id: "batch",
    label: text("batchNumber"),
    weight: 14,
    ...listColumnSizes.batch,
    value: display,
    sortValue: (row) => row.production_batches?.[0]?.code ?? "",
    title: (row) => batchSearch(row) || emptyTitle,
    content: (row) =>
      row.production_batches?.length ? (
        <button type="button" class="cell-link" onClick={() => details(row)}>
          {display(row)}
        </button>
      ) : (
        "—"
      )
  };
}

export function BatchDetails(props: {
  owner: LabelEntry;
  batches?: readonly ProductionBatch[];
  language: Language;
  onLabel?: (entry: LabelEntry) => void;
}) {
  const text = (key: LabelKey) => messages[props.language][key];
  return (
    <Show when={props.batches?.length}>
      <section class="batch-details">
        <strong>{text(props.batches!.length === 1 ? "batchNumber" : "batches")}</strong>
        <ul>
          <For each={props.batches}>
            {(batch) => (
              <li>
                <b>{batch.code}</b>
                <small>
                  {formatDate(batch.mixed_at, props.language, true)} ·{" "}
                  {formatDecimal(batch.produced_ml, props.language)} ml
                </small>
                <Show when={props.onLabel}>
                  <button
                    class="icon-button"
                    type="button"
                    title={text("createLabel")}
                    aria-label={`${text("createLabel")} · ${batch.code}`}
                    onClick={() => props.onLabel?.({ ...props.owner, batch: batch.code })}
                  >
                    <Icon name="tabLabels" />
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
