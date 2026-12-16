export function TableSelectionCheckbox(props: {
  label: string;
  checked: boolean;
  appearance?: "checkbox" | "switch";
  disabled?: boolean;
  inputRef?: (element: HTMLInputElement) => void;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      class="table-selection"
      classList={{ "is-switch": props.appearance === "switch" }}
      title={props.label}
      onClick={(event) => event.stopPropagation()}
      onDblClick={(event) => event.stopPropagation()}
    >
      <input
        ref={props.inputRef}
        type="checkbox"
        role={props.appearance === "switch" ? "switch" : undefined}
        aria-label={props.label}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      <span aria-hidden="true" />
    </label>
  );
}
