import type { TableColumn } from "../../components/DataTable";
import type { WorkflowText } from "../text";
import { PackageActiveBadge } from "./PackageActiveBadge";

export function packageSequenceColumns<Row extends { id: string }>(options: {
  text: WorkflowText;
  number: (id: string) => number;
  active: (id: string) => boolean;
  move?: {
    disabled: () => boolean;
    moving: () => string | null;
    pointer: (event: PointerEvent, id: string) => void;
    keyboard: (event: KeyboardEvent, id: string) => void;
  };
}): TableColumn<Row>[] {
  return [
    {
      id: "sequence",
      label: options.text("packageOrderNumber"),
      sortable: false,
      compactWidth: options.move ? 76 : 46,
      weight: 1,
      value: (row) => options.number(row.id),
      content: (row) => (
        <span class="package-sequence">
          {options.move && (
            <button
              type="button"
              class="column-drag-handle package-order-grip"
              data-package-move={row.id}
              data-moving={options.move.moving() === row.id}
              aria-label={options.text("packageMove")}
              title={options.text("packageMove")}
              disabled={options.move.disabled()}
              draggable={false}
              onPointerDown={(event) => options.move!.pointer(event, row.id)}
              onKeyDown={(event) => options.move!.keyboard(event, row.id)}
            />
          )}
          <span>{options.number(row.id)}</span>
        </span>
      )
    },
    {
      id: "active",
      label: "",
      sortable: false,
      compactWidth: 88,
      weight: 1,
      value: (row) => (options.active(row.id) ? options.text("packageActive") : ""),
      content: (row) => <PackageActiveBadge active={options.active(row.id)} text={options.text} />
    }
  ];
}
