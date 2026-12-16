import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { createEffect, createSignal, onCleanup, untrack } from "solid-js";

/** Preview only while dragging. Persist a single revision-checked command on release. */
export function createPackageReorder(options: {
  root: () => HTMLElement | undefined;
  ids: () => readonly string[];
  identity: () => string;
  disabled: () => boolean;
  commit: (ids: readonly string[]) => Promise<void>;
  onPage: (page: number) => void;
}) {
  const [preview, setPreview] = createSignal<readonly string[] | null>(null);
  const [moving, setMoving] = createSignal<string | null>(null);
  let cleanup: (() => void) | undefined;
  let disposed = false;
  let saving = false;
  let identity = "";
  const cancel = () => {
    cleanup?.();
    cleanup = undefined;
    setMoving(null);
    if (!saving) setPreview(null);
  };
  const commit = async (ids: readonly string[], id: string) => {
    saving = true;
    try {
      await options.commit(ids);
    } finally {
      saving = false;
      if (!disposed) {
        setPreview(null);
        setMoving(null);
        queueMicrotask(() => {
          if (!disposed)
            for (const handle of options.root()?.querySelectorAll<HTMLButtonElement>("[data-package-move]") ??
              []) {
              if (handle.dataset.packageMove === id) handle.focus({ preventScroll: true });
            }
        });
      }
    }
  };
  createEffect(() => {
    const current = options.identity();
    const disabled = options.disabled();
    if (moving() && !saving && (disabled || current !== identity)) cancel();
  });
  onCleanup(() => {
    disposed = true;
    cancel();
  });
  const pointer = (event: PointerEvent, id: string) => {
    if (event.button !== 0 || !event.isPrimary || options.disabled() || moving() || saving) return;
    event.preventDefault();
    const root = options.root();
    if (!root) return;
    identity = options.identity();
    let x = event.clientX,
      y = event.clientY;
    let moved = false;
    let frame = 0;
    let hoverPage: HTMLButtonElement | null = null;
    let hoverSince = 0;
    const startY = y;
    const handle = event.currentTarget as HTMLButtonElement;
    handle.focus({ preventScroll: true });
    handle.setPointerCapture?.(event.pointerId);
    setPreview([...options.ids()]);
    setMoving(id);
    const scrollParent = (() => {
      let element: HTMLElement | null = handle.closest(".table-scroll") ?? root;
      while (element) {
        if (
          /(auto|scroll)/u.test(getComputedStyle(element).overflowY) &&
          element.scrollHeight > element.clientHeight
        )
          return element;
        element = element.parentElement;
      }
      return null;
    })();
    const updatePosition = () => {
      if (moved) {
        const bounds = root.getBoundingClientRect();
        if (x >= bounds.left && x <= bounds.right) {
          if (scrollParent) {
            const area = scrollParent.getBoundingClientRect();
            const delta = y < area.top + 32 ? -10 : y > area.bottom - 32 ? 10 : 0;
            if (delta) scrollParent.scrollBy(0, delta);
          }
          const row = document.elementFromPoint(x, y)?.closest<HTMLTableRowElement>("tbody tr[data-row-id]");
          if (row && root.contains(row) && row.dataset.rowId && row.dataset.rowId !== id) {
            const rect = row.getBoundingClientRect();
            const target = row.dataset.rowId;
            const ids = [...(preview() ?? options.ids())].filter((entry) => entry !== id);
            const index = ids.indexOf(target) + (y > rect.top + rect.height / 2 ? 1 : 0);
            ids.splice(index, 0, id);
            if (ids.some((entry, i) => entry !== preview()?.[i])) setPreview(ids);
          }
          const button =
            [...root.querySelectorAll<HTMLButtonElement>(".table-pagination-actions button")].find(
              (element) => {
                const rect = element.getBoundingClientRect();
                return (
                  !element.disabled && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
                );
              }
            ) ?? null;
          if (button !== hoverPage) {
            hoverPage = button;
            hoverSince = performance.now();
          } else if (button && performance.now() - hoverSince > 550) {
            button.click();
            hoverSince = performance.now();
          }
        }
      }
    };
    const update = () => {
      updatePosition();
      frame = requestAnimationFrame(update);
    };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      x = next.clientX;
      y = next.clientY;
      moved ||= Math.abs(y - startY) > 3;
      next.preventDefault();
    };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      x = next.clientX;
      y = next.clientY;
      moved ||= Math.abs(y - startY) > 3;
      updatePosition();
      const ids = preview();
      const rect = root.getBoundingClientRect();
      const inside =
        next.clientX >= rect.left &&
        next.clientX <= rect.right &&
        next.clientY >= rect.top &&
        next.clientY <= rect.bottom;
      cleanup?.();
      cleanup = undefined;
      if (moved && inside && ids && !options.disabled() && identity === options.identity())
        void commit(ids, id);
      else cancel();
    };
    const onPointerCancel = (next: PointerEvent) => {
      if (next.pointerId === event.pointerId) cancel();
    };
    const escape = (next: KeyboardEvent) => {
      if (next.key === "Escape") {
        next.preventDefault();
        next.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    cleanup = () =>
      untrack(() => {
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", onPointerCancel);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("keydown", escape, true);
        if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      });
    frame = requestAnimationFrame(update);
  };
  const keyboard = (event: KeyboardEvent, id: string) => {
    if (!event.altKey || options.disabled() || moving() || saving) return;
    const ids = [...options.ids()];
    const index = ids.indexOf(id);
    const target =
      event.key === "ArrowUp"
        ? index - 1
        : event.key === "ArrowDown"
          ? index + 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? ids.length - 1
              : -1;
    if (index < 0 || target < 0 || target >= ids.length || target === index) return;
    event.preventDefault();
    ids.splice(index, 1);
    ids.splice(target, 0, id);
    setPreview(ids);
    options.onPage(Math.floor(target / DRAWER_PAGE_SIZE));
    void commit(ids, id);
  };
  return { preview, moving, pointer, keyboard, busy: () => Boolean(moving()) || preview() !== null };
}
