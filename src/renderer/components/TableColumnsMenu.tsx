import { DrawerTableSizing } from "./drawer-sizing";
import {
  useContext,
  Show,
  createEffect,
  createSignal,
  createUniqueId,
  on,
  onCleanup,
  onMount
} from "solid-js";
import { Portal } from "solid-js/web";
import { Icon } from "./Icon";
import { observeResize } from "./observeResize";
import { TableColumnsPanel, type TableColumnsProps } from "./TableColumnsPanel";

function ColumnsPopover(
  props: TableColumnsProps & {
    id: string;
    trigger: HTMLButtonElement;
    mount: HTMLElement;
    focusOnOpen: boolean;
    onClose: (restoreFocus?: boolean) => void;
    onEnter: () => void;
    onLeave: () => void;
    onInteract: () => void;
  }
) {
  let menu!: HTMLDivElement;
  const [position, setPosition] = createSignal({ left: 0, top: 0, maxHeight: window.innerHeight - 16 });
  onMount(() => {
    const place = () => {
      const anchor = props.trigger.getBoundingClientRect();
      const below = Math.max(0, window.innerHeight - anchor.bottom - 14);
      const above = Math.max(0, anchor.top - 14);
      const upwards = menu.scrollHeight + 2 > below && above > below;
      const maxHeight = Math.max(0, upwards ? above : below);
      const height = Math.min(menu.scrollHeight + 2, maxHeight);
      setPosition({
        left: Math.max(
          8,
          Math.min(anchor.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)
        ),
        top: upwards ? anchor.top - height - 6 : anchor.bottom + 6,
        maxHeight
      });
    };
    place();
    const stopObserving = observeResize([menu], place);
    if (props.focusOnOpen)
      menu.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus({ preventScroll: true });
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && (menu.contains(target) || props.trigger.contains(target));
    const closeOutside = (event: Event) => {
      if (!isInside(event.target)) props.onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      props.onClose(isInside(document.activeElement));
    };
    const close = () => props.onClose();
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node && menu.contains(event.target))) close();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    onCleanup(() => {
      stopObserving();
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    });
  });
  return (
    <Portal mount={props.mount}>
      <div
        ref={menu}
        id={props.id}
        class="table-columns-menu"
        role="dialog"
        aria-modal="false"
        aria-label={props.text("columns")}
        style={{
          left: `${position().left}px`,
          top: `${position().top}px`,
          "max-height": `${position().maxHeight}px`
        }}
        onPointerEnter={() => props.onEnter()}
        onPointerLeave={() => props.onLeave()}
        onPointerDown={() => props.onInteract()}
        onFocusIn={() => props.onInteract()}
        onDragStart={() => props.onInteract()}
      >
        <header class="table-columns-menu-header">
          <h2>{props.text("columns")}</h2>
          <button
            type="button"
            class="icon-button round"
            title={props.text("close")}
            aria-label={props.text("close")}
            onClick={() => props.onClose(true)}
          >
            <Icon name="close" />
          </button>
        </header>
        <TableColumnsPanel
          reorderable={props.reorderable}
          columns={props.columns}
          layout={props.layout}
          onLayout={props.onLayout}
          text={props.text}
        />
      </div>
    </Portal>
  );
}

type ColumnsMenuProps = TableColumnsProps & { tableKey: string; mount: () => HTMLElement };

export function TableColumnsMenu(props: ColumnsMenuProps) {
  const drawer = useContext(DrawerTableSizing);
  return (
    <Show when={!drawer}>
      <ColumnsMenuTrigger {...props} />
    </Show>
  );
}

function ColumnsMenuTrigger(props: ColumnsMenuProps) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  let pinned = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  const clearTimers = () => {
    clearTimeout(openTimer);
  };
  const close = (restoreFocus = false) => {
    clearTimers();
    pinned = false;
    setOpen(false);
    if (restoreFocus) trigger.focus({ preventScroll: true });
  };
  const pin = () => {
    clearTimers();
    pinned = true;
  };
  const focusMenu = () =>
    document
      .getElementById(id)
      ?.querySelector<HTMLInputElement>("input:not(:disabled)")
      ?.focus({ preventScroll: true });
  const activate = () => {
    pin();
    setOpen(true);
    focusMenu();
  };
  const leave = () => {
    clearTimers();
  };
  createEffect(
    on(
      () => props.tableKey,
      () => close(),
      { defer: true }
    )
  );
  onCleanup(clearTimers);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="icon-button"
        data-action="columns"
        title={props.text("columns")}
        aria-label={props.text("columns")}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        onPointerEnter={(event) => {
          clearTimers();
          if (event.pointerType === "mouse" && !event.buttons)
            openTimer = setTimeout(() => setOpen(true), 140);
        }}
        onPointerLeave={leave}
        onClick={() => {
          if (open() && pinned) close();
          else activate();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            activate();
          }
        }}
      >
        <Icon name="columns" />
      </button>
      <Show when={open()}>
        <ColumnsPopover
          reorderable={props.reorderable}
          id={id}
          trigger={trigger}
          mount={props.mount()}
          focusOnOpen={pinned}
          onClose={close}
          onEnter={clearTimers}
          onLeave={leave}
          onInteract={pin}
          columns={props.columns}
          layout={props.layout}
          onLayout={props.onLayout}
          text={props.text}
        />
      </Show>
    </>
  );
}
