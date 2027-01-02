import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { observeResize } from "./observeResize";

export function AnchoredMenu(props: {
  id: string;
  label: string;
  class: string;
  trigger: HTMLElement;
  anchor?: HTMLElement;
  mount: () => HTMLElement;
  align?: "left" | "right";
  width?: number;
  matchWidth?: boolean;
  minWidth?: number;
  preferAbove?: boolean;
  optionSelector: string;
  onClose: (restoreFocus?: boolean) => void;
  children: JSX.Element;
}) {
  let panel!: HTMLDivElement;
  const [position, setPosition] = createSignal<JSX.CSSProperties>({
    left: "0px",
    top: "0px",
    width: "336px",
    "max-height": "360px"
  });
  onMount(() => {
    const anchor = props.anchor ?? props.trigger;
    const place = () => {
      const bounds = anchor.getBoundingClientRect();
      const gap = 4;
      const width = Math.max(
        0,
        Math.min(
          props.matchWidth ? Math.max(props.minWidth ?? 280, bounds.width) : (props.width ?? 336),
          window.innerWidth - 16
        )
      );
      const below = Math.max(0, window.innerHeight - bounds.bottom - 48);
      const above = Math.max(0, bounds.top - 8 - gap);
      const upwards = props.preferAbove ? above >= 180 || above > below : below < 220 && above > below;
      setPosition({
        left:
          Math.max(
            8,
            Math.min(
              props.align === "right" ? bounds.right - width : bounds.left,
              window.innerWidth - width - 8
            )
          ) + "px",
        top: upwards ? "auto" : bounds.bottom + gap + "px",
        bottom: upwards ? window.innerHeight - bounds.top + gap + "px" : "auto",
        width: width + "px",
        "max-height": Math.min(360, upwards ? above : below) + "px"
      });
    };
    place();
    const stopObserving = observeResize([anchor], place);
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (panel.contains(target) || props.trigger.contains(target));
    const outside = (event: Event) => {
      if (!inside(event.target)) props.onClose();
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node && panel.contains(event.target))) props.onClose();
    };
    const close = () => props.onClose();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    // Keep an active colour input mounted while the system picker has focus.
    const blur = () => {
      if (!panel.querySelector('input[type="color"]:focus')) close();
    };
    window.addEventListener("blur", blur);
    panel.querySelector<HTMLInputElement>('input[type="search"]:enabled')?.focus({ preventScroll: true });
    onCleanup(() => {
      stopObserving();
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", blur);
    });
  });
  return (
    <Portal mount={props.mount()}>
      <div
        ref={panel}
        id={props.id}
        class={"anchored-menu " + props.class}
        role="dialog"
        aria-modal="false"
        aria-label={props.label}
        style={position()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (event.target instanceof Element && event.target.closest("select")?.matches(":open")) {
              event.stopPropagation();
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            props.onClose(true);
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            const controls = [
              ...panel.querySelectorAll<HTMLElement>('input[type="search"]:enabled, ' + props.optionSelector)
            ];
            const current = controls.indexOf(document.activeElement as HTMLElement);
            if (current < 0) return;
            event.preventDefault();
            event.stopPropagation();
            const next =
              controls[
                Math.max(0, Math.min(controls.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)))
              ];
            next?.focus({ preventScroll: true });
            if (next?.matches(props.optionSelector)) next.scrollIntoView?.({ block: "nearest" });
          }
        }}
      >
        {props.children}
      </div>
    </Portal>
  );
}
