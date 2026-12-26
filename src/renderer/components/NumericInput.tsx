import { createRenderEffect, splitProps, type JSX } from "solid-js";
import { parseDecimalInput, stepNumericInput } from "./numeric-input";

export type NumericInputProps = Omit<JSX.InputHTMLAttributes<HTMLInputElement>, "onWheel" | "on:wheel"> & {
  wheelStep?: number;
};

/** Numeric editing through the existing input callback; wheel changes require focus. */
export function NumericInput(props: NumericInputProps) {
  const [local, attributes] = splitProps(props, ["wheelStep", "onFocus", "onBlur", "onInput", "onKeyDown"]);
  const placeholder = () => attributes.placeholder ?? "0";
  let hiddenZero: string | null = null;
  createRenderEffect(() => {
    // An external load/reset supersedes the temporary presentation of the old value.
    void attributes.value;
    hiddenZero = null;
  });
  const restore = (field: HTMLInputElement) => {
    if (hiddenZero !== null && field.value === "") field.value = hiddenZero;
    hiddenZero = null;
  };
  const call = <E extends Event>(
    handler: ((event: E) => void) | { 0: (data: unknown, event: E) => void; 1: unknown } | undefined,
    event: E
  ) => {
    if (typeof handler === "function") handler(event);
    else if (handler) handler[0](handler[1], event);
  };
  return (
    <input
      {...attributes}
      placeholder={placeholder()}
      data-numeric-input
      data-zero-placeholder={parseDecimalInput(placeholder()) === 0 || undefined}
      data-wheel-step={local.wheelStep}
      onFocus={(event) => {
        const field = event.currentTarget;
        if (!field.matches(":disabled") && !field.readOnly && parseDecimalInput(field.value) === 0) {
          hiddenZero = field.value;
          field.value = "";
        }
        call(local.onFocus, event);
      }}
      onInput={(event) => {
        hiddenZero = null;
        call(local.onInput, event);
      }}
      onBlur={(event) => {
        restore(event.currentTarget);
        call(local.onBlur, event);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") restore(event.currentTarget);
        call(local.onKeyDown, event);
      }}
      on:wheel={(event) => stepNumericInput(event, hiddenZero ?? undefined)}
    />
  );
}
