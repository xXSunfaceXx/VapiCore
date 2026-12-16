import { createSignal } from "solid-js";
export function createTableScrollState() {
  const [version, setVersion] = createSignal(0);
  let top = 0;
  let atEnd = false;
  return {
    version,
    capture: (viewport: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">) => {
      const maximum = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      top = Math.max(0, Math.min(maximum, viewport.scrollTop));
      atEnd = maximum > 0 && maximum - top <= 1;
    },
    restore: (viewport: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">) => {
      const maximum = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      viewport.scrollTop = atEnd ? maximum : Math.min(top, maximum);
    },
    reset: () => {
      top = 0;
      atEnd = false;
      setVersion((previous) => previous + 1);
    }
  };
}
export type TableScrollState = ReturnType<typeof createTableScrollState>;
