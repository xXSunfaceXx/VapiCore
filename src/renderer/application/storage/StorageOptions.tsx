import { createMemo, For, splitProps, type JSX } from "solid-js";
import type { StorageContainerRow } from "../../../shared/types";
import { createSelectBinding } from "../../components/createSelectBinding";

export const STORAGE_POSITION_EXAMPLE = "A1";

export type StorageChoice = Pick<StorageContainerRow, "id" | "code" | "name" | "color">;

export function storageOptionLabel(container: StorageChoice) {
  return [container.code, container.name].filter(Boolean).join(" · ");
}

function StorageChoiceButton(props: { code?: string }) {
  return (
    <button type="button" class="storage-choice">
      {props.code ?? document.createElement("selectedcontent")}
    </button>
  );
}

type StorageSelectProps = Omit<JSX.SelectHTMLAttributes<HTMLSelectElement>, "value" | "ref" | "style"> & {
  containers: readonly StorageChoice[];
  value: string;
};

export function StorageSelect(props: StorageSelectProps) {
  const [field, attributes] = splitProps(props, ["containers", "value", "children"]);
  const selected = createMemo(() => field.containers.find((container) => container.id === field.value));
  const selection = createSelectBinding(
    () => field.value,
    () => field.containers
  );
  return (
    <select
      {...attributes}
      ref={selection}
      value={field.value}
      title={selected()?.name}
      style={{ "--storage-option-color": selected()?.color }}
    >
      <StorageChoiceButton code={selected()?.code} />
      {field.children}
      <StorageOptions containers={field.containers} />
    </select>
  );
}

export function StorageOptions(props: { containers: readonly StorageChoice[] }) {
  return (
    <For each={props.containers}>
      {(container) => (
        <option
          value={container.id}
          class="storage-option"
          style={{ "--storage-option-color": container.color }}
        >
          {storageOptionLabel(container)}
        </option>
      )}
    </For>
  );
}
