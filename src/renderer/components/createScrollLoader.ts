import { createEffect, on, onCleanup, onMount, type Accessor } from "solid-js";

export function createScrollLoader(options: {
  ready: Accessor<boolean>;
  version: Accessor<unknown>;
  reset: Accessor<unknown>;
  load: () => void;
}) {
  let viewport: HTMLElement | undefined;
  let mounted = false;
  let frame: number | undefined;
  let observer: ResizeObserver | undefined;
  const schedule = () => {
    if (!mounted || frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (!viewport || viewport.clientHeight <= 0 || !options.ready()) return;
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 80) options.load();
    });
  };
  createEffect(
    on(options.reset, () => {
      if (viewport) viewport.scrollTop = 0;
      schedule();
    })
  );
  createEffect(on(() => [options.ready(), options.version()], schedule));
  onMount(() => {
    mounted = true;
    viewport?.addEventListener("scroll", schedule, { passive: true });
    if (typeof ResizeObserver !== "undefined" && viewport) {
      observer = new ResizeObserver(schedule);
      observer.observe(viewport);
    }
    schedule();
  });
  onCleanup(() => {
    mounted = false;
    viewport?.removeEventListener("scroll", schedule);
    observer?.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  });
  return (element: HTMLElement) => {
    viewport = element;
  };
}
