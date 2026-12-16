import { createEffect, createMemo, createSignal, on, splitProps, untrack } from "solid-js";
import { NumericInput, type NumericInputProps } from "./NumericInput";
import { parseDecimalInput } from "./numeric-input";
export { parseDecimalInput } from "./numeric-input";

type DecimalInputProps = Omit<NumericInputProps, "type" | "value" | "onInput" | "onBlur" | "ref"> & {
  value: number | null;
  onValue: (value: number | null) => void;
  validationMessage: string;
  minimumFractionDigits?: number;
  compactIntegers?: boolean;
  emptyAsZero?: boolean;
};

const displayValue = (value: number | null, minimumFractionDigits = 0) => {
  if (value === null || !Number.isFinite(value)) return "";
  const text = String(value);
  if (value === 0 || !minimumFractionDigits || text.includes("e")) return text;
  const [integer, fraction = ""] = text.split(".");
  return `${integer}.${fraction.padEnd(minimumFractionDigits, "0")}`;
};

export function DecimalInput(props: DecimalInputProps) {
  const [local, attributes] = splitProps(props, [
    "value",
    "onValue",
    "validationMessage",
    "min",
    "max",
    "step",
    "minimumFractionDigits",
    "compactIntegers",
    "emptyAsZero",
    "aria-invalid"
  ]);
  const display = (value: number | null, enteredDecimal = false) =>
    displayValue(
      value,
      local.compactIntegers && Number.isInteger(value) && !enteredDecimal ? 0 : local.minimumFractionDigits
    );
  let emitted = untrack(() => local.value);
  const [raw, setRaw] = createSignal(untrack(() => display(emitted)));
  let field!: HTMLInputElement;
  createEffect(
    on(
      () => local.value,
      (value) => {
        if (!Object.is(value, emitted)) {
          emitted = value;
          setRaw(display(value));
        }
      }
    )
  );
  const invalid = createMemo(() => {
    const value = parseDecimalInput(raw());
    if (value === null) return false;
    if (!Number.isFinite(value)) return true;
    if (local.min !== undefined && value < Number(local.min)) return true;
    if (local.max !== undefined && value > Number(local.max)) return true;
    if (local.step !== undefined && local.step !== "any" && Number(local.step) > 0) {
      const steps = (value - Number(local.min ?? 0)) / Number(local.step);
      if (Math.abs(steps - Math.round(steps)) > 1e-8) return true;
    }
    return false;
  });
  createEffect(() => field.setCustomValidity(invalid() ? local.validationMessage : ""));
  return (
    <NumericInput
      {...attributes}
      ref={field}
      type="text"
      inputMode={attributes.inputMode ?? "decimal"}
      min={local.min}
      max={local.max}
      step={local.step}
      value={raw()}
      aria-invalid={invalid() || local["aria-invalid"]}
      onInput={(event) => {
        if (event.currentTarget.matches(":disabled") || event.currentTarget.readOnly) return;
        let next = event.currentTarget.value;
        if (local.emptyAsZero && !next.trim()) {
          next = "0";
          event.currentTarget.value = next;
          event.currentTarget.select();
        }
        setRaw(next);
        emitted = parseDecimalInput(next);
        local.onValue(emitted);
      }}
      onBlur={() => {
        if (!invalid()) setRaw(display(local.value, /[.,]/.test(raw())));
      }}
    />
  );
}
