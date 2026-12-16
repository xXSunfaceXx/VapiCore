import { createEffect, on } from "solid-js";

export function createSelectBinding(value: () => string, options: () => readonly unknown[]) {
  let select!: HTMLSelectElement;
  createEffect(
    on(
      () => [value(), options()] as const,
      ([selected]) => {
        select.value = selected;
      }
    )
  );
  return (element: HTMLSelectElement) => {
    select = element;
  };
}
