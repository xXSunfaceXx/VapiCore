import { createMemo } from "solid-js";
import type { OutputPackageContext } from "../../../shared/application/output-package-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { NumericInput } from "../../components/NumericInput";
import { messages, type Language } from "../../labels";
import { normalizeStoragePosition } from "../metadata/model";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import type { WorkflowText } from "../text";
import type { OutputDraft } from "./output-model";

export function OutputPackageFields(props: {
  output: OutputDraft;
  context: OutputPackageContext;
  valid: boolean;
  prefix: string;
  onChange: (output: OutputDraft) => void;
  text: WorkflowText;
  language: Language;
  disabled: boolean;
}) {
  const output = () => props.output;
  const update = (patch: Partial<OutputDraft>) => props.onChange({ ...output(), ...patch });
  const packageId = createMemo(() => output().id);
  const columns = createMemo<TableColumn<string>[]>(() => [
    {
      id: "name",
      label: props.text("ui.packages.name"),
      weight: 31,
      sortable: false,
      value: () => output().label,
      content: () => (
        <input
          name={props.prefix + "-package-label"}
          placeholder={props.text("ui.packages.entryLabel", { index: 1 })}
          aria-label={props.text("ui.packages.name")}
          maxLength={24}
          value={output().label}
          onInput={(event) => update({ label: event.currentTarget.value })}
        />
      )
    },
    {
      id: "capacity",
      label: props.text("ui.packages.capacityShort"),
      weight: 23,
      sortable: false,
      value: () => output().capacity,
      content: () => (
        <NumericInput
          name={props.prefix + "-package-capacity"}
          aria-label={props.text("ui.packages.capacity")}
          min={0}
          inputMode="decimal"
          value={output().capacity}
          aria-invalid={!props.valid}
          onInput={(event) => update({ capacity: event.currentTarget.value, autoCapacity: false })}
        />
      )
    },
    {
      id: "storage",
      label: props.text("ui.storageManager.container"),
      weight: 25,
      sortable: false,
      value: () => props.context.containers.find((item) => item.id === output().containerId)?.name ?? "",
      content: () => (
        <StorageSelect
          containers={props.context.containers}
          name={props.prefix + "-container"}
          aria-label={props.text("ui.storageManager.container")}
          value={output().containerId}
          onChange={(event) => update({ containerId: event.currentTarget.value, position: "" })}
        >
          <option value="">{props.text("ui.storageManager.noContainer")}</option>
        </StorageSelect>
      )
    },
    {
      id: "position",
      label: props.text("ui.storageManager.position"),
      weight: 21,
      sortable: false,
      value: () => output().position,
      content: () => (
        <input
          name={props.prefix + "-position"}
          aria-label={props.text("ui.storageManager.position")}
          maxLength={6}
          disabled={props.disabled || !output().containerId}
          value={output().position}
          placeholder={STORAGE_POSITION_EXAMPLE}
          onInput={(event) => {
            const position = normalizeStoragePosition(event.currentTarget.value);
            event.currentTarget.value = position;
            update({ position });
          }}
        />
      )
    }
  ]);
  return (
    <fieldset class="output-package-fields" disabled={props.disabled}>
      <legend>{props.text("ui.recipePackages.destinationTitle")}</legend>
      <DataTable
        label={props.text("ui.recipePackages.destinationTitle")}
        tableKey={props.prefix + "-output-package"}
        rows={[packageId()]}
        columns={columns()}
        rowId={(id) => id}
        language={props.language}
        text={(key) => messages[props.language][key]}
      />
    </fieldset>
  );
}
