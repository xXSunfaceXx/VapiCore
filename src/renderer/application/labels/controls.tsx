import { createSignal, createUniqueId, Show, type JSX } from "solid-js";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import { NumericInput } from "../../components/NumericInput";
import { parseDecimalInput } from "../../components/numeric-input";
import { Glyph, type GlyphName } from "./icons";

export function Popup(props: {
  label: string;
  mount: () => HTMLElement;
  disabled?: boolean;
  align?: "left" | "right";
  picker?: boolean;
  trigger: JSX.Element;
  children: (close: () => void) => JSX.Element;
}) {
  let trigger!: HTMLButtonElement;
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const close = (focus = false) => {
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement &&
      active.closest(".label-measure") &&
      document.getElementById(id)?.contains(active)
    )
      active.blur();
    setOpen(false);
    if (focus) trigger.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        class={props.picker ? "label-picker" : "label-tool"}
        title={props.label}
        aria-label={props.label}
        aria-haspopup="dialog"
        aria-controls={open() ? id : undefined}
        aria-expanded={open()}
        disabled={props.disabled}
        onClick={() => (open() ? close() : setOpen(true))}
      >
        {props.trigger}
      </button>
      <Show when={open() && !props.disabled}>
        <AnchoredMenu
          id={id}
          label={props.label}
          class="label-popup"
          trigger={trigger}
          mount={props.mount}
          align={props.align}
          optionSelector="button:enabled"
          onClose={close}
        >
          {props.children(() => close())}
        </AnchoredMenu>
      </Show>
    </>
  );
}

export function Tool(props: {
  name: GlyphName;
  label: string;
  active?: boolean;
  disabled?: boolean;
  click: () => void;
}) {
  return (
    <button
      class="label-tool"
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={() => props.click()}
    >
      <Glyph name={props.name} />
    </button>
  );
}

// Keep an incomplete decimal local until it is valid. Escape restores the original measurement.
export function Measure(props: {
  label: string;
  hint?: string;
  unit?: string;
  value: number;
  range: readonly [number, number];
  step?: number;
  start?: () => void;
  preview?: (n: number) => void;
  commit: (n: number) => void;
  cancel?: () => void;
  disabled?: boolean;
}) {
  const [raw, setRaw] = createSignal<string>();
  function parsed() {
    const n = parseDecimalInput(raw() ?? String(props.value));
    return n !== null && n >= props.range[0] && n <= props.range[1] ? Math.round(n * 100) / 100 : null;
  }
  let initial = 0,
    cancelled = false;
  return (
    <label class="label-measure" title={props.hint ?? props.label}>
      <NumericInput
        value={raw() ?? String(props.value)}
        aria-label={props.label}
        inputmode="decimal"
        min={props.range[0]}
        max={props.range[1]}
        maxLength={7}
        wheelStep={props.step ?? 1}
        disabled={props.disabled}
        aria-invalid={parsed() === null}
        onFocus={(e) => {
          initial = props.value;
          cancelled = false;
          setRaw(String(initial));
          props.start?.();
          e.currentTarget.select();
        }}
        onInput={(e) => {
          setRaw(e.currentTarget.value);
          const value = parsed();
          if (value !== null) props.preview?.(value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" || e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            cancelled = e.key === "Escape";
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const val = parsed();
          if (cancelled || val === null || val === initial) props.cancel?.();
          else props.commit(val);
          setRaw(undefined);
        }}
      />
      {props.unit}
    </label>
  );
}
