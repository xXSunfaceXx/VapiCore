import { createEffect, createSignal, createUniqueId, For, Show } from "solid-js";
import {
  AROMA_MAP_BASE_FILTERS,
  type AromaMapSelection
} from "../../../shared/application/aroma-map-contract";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import type { WorkflowText } from "../text";
import "../../components/multi-select.css";

export function AromaMapBases(props: {
  selection: AromaMapSelection;
  label: string;
  text: WorkflowText;
  disabled: boolean;
  mount: () => HTMLElement;
  onChange: (patch: Partial<AromaMapSelection>) => void;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const close = (focus = false) => {
    setOpen(false);
    if (focus && trigger.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (props.disabled) close();
  });
  return (
    <div class="aroma-map-bases multi-select">
      <button
        ref={trigger}
        type="button"
        class="multi-select-trigger"
        data-aroma-bases-trigger
        title={props.label}
        aria-label={props.label}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        disabled={props.disabled}
        onClick={() => setOpen(!open())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            queueMicrotask(() =>
              document.getElementById(id)?.querySelector<HTMLInputElement>('input[role="switch"]')?.focus()
            );
          }
        }}
      >
        <span>{props.label}</span>
        <span class="dropdown-indicator" aria-hidden="true" />
      </button>
      <Show when={open()}>
        <AnchoredMenu
          id={id}
          label={props.label}
          class="multi-select-menu aroma-map-bases-menu"
          trigger={trigger}
          mount={props.mount}
          matchWidth
          minWidth={180}
          optionSelector='input[role="switch"]:not(:disabled)'
          onClose={close}
        >
          <div class="multi-select-options" role="group" aria-label={props.label}>
            <For each={AROMA_MAP_BASE_FILTERS}>
              {({ key, kind }) => (
                <label>
                  <input
                    type="checkbox"
                    role="switch"
                    data-aroma-base={kind}
                    checked={props.selection[key]}
                    disabled={props.disabled}
                    onChange={(event) => {
                      if (!props.disabled) props.onChange({ [key]: event.currentTarget.checked });
                    }}
                  />
                  <span>{props.text(`labels.typeColor.${kind}`)}</span>
                </label>
              )}
            </For>
          </div>
        </AnchoredMenu>
      </Show>
    </div>
  );
}
