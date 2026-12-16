import { For, createEffect, createSignal, on, onCleanup, onMount, untrack } from "solid-js";
import { Portal } from "solid-js/web";
import { Icon, type IconName } from "./Icon";
import { useActionFeedback } from "./PointerFeedback";

export type MenuAction = {
  label: string;
  icon: IconName;
  danger?: boolean;
  feedback?: "copy";
  run: (onConfirmed?: () => void) => void;
};

export function ContextMenu(props: {
  x: number;
  y: number;
  actions: MenuAction[];
  onClose: () => void;
  mount: HTMLElement;
}) {
  const feedback = useActionFeedback();
  let menu!: HTMLDivElement;
  const [position, setPosition] = createSignal(untrack(() => ({ x: props.x, y: props.y })));
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  onMount(() => {
    createEffect(
      on(
        () => [props.x, props.y, props.actions] as const,
        () => {
          const bounds = menu.getBoundingClientRect();
          const right = window.innerWidth - 4;
          const bottom = window.innerHeight - 4;
          const x = props.x + bounds.width <= right ? props.x : props.x - bounds.width;
          const y = props.y + bounds.height <= bottom ? props.y : props.y - bounds.height;
          setPosition({
            x: Math.max(4, Math.min(x, right - bounds.width)),
            y: Math.max(4, Math.min(y, bottom - bounds.height))
          });
        }
      )
    );
    menu.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const closeOutside = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node)) props.onClose();
    };
    const closeOnScroll = () => props.onClose();
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("resize", closeOnScroll);
    onCleanup(() => {
      document.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("resize", closeOnScroll);
    });
  });
  return (
    <Portal mount={props.mount}>
      <div
        ref={menu}
        role="menu"
        class="context-menu"
        style={{ left: `${position().x}px`, top: `${position().y}px` }}
        onKeyDown={(event) => {
          const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>("button"));
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            buttons[
              (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
            ]?.focus();
          } else if (event.key === "Escape") {
            event.preventDefault();
            props.onClose();
            opener?.focus();
          } else if (event.key === "Tab") props.onClose();
        }}
      >
        <For each={props.actions}>
          {(action) => (
            <button
              type="button"
              role="menuitem"
              classList={{ "context-menu-danger": action.danger }}
              aria-label={action.label}
              onClick={(event) => {
                const confirmed = action.feedback && feedback?.begin(action.feedback, event, props.mount);
                props.onClose();
                action.run(confirmed);
              }}
            >
              <Icon name={action.icon} class={"context-icon-" + action.icon} context />
              <span>{action.label}</span>
            </button>
          )}
        </For>
      </div>
    </Portal>
  );
}
