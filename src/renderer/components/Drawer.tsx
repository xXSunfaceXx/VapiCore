import { Show, createSignal, createUniqueId, onCleanup, onMount, untrack, type JSX } from "solid-js";
import { StatusMessage } from "../status/Status";
import { Icon } from "./Icon";
import { DRAWER_DEFAULT_WIDTH, clampDrawerWidth } from "../drawer-sizing";
import type { LabelKey } from "../labels";
import { DrawerTableSizing, drawerWidths, setDrawerWidths } from "./drawer-sizing";

type DrawerProps = {
  title: string;
  titleIcon?: JSX.Element;
  width: number;
  availableWidth: number;
  onWidth: (width: number) => void;
  onClose: () => void;
  confirmDiscard: boolean;
  onDiscard: () => void;
  onKeep: () => void;
  text: (key: LabelKey) => string;
  children: JSX.Element;
  footer?: JSX.Element;
  footerVisible: boolean;
  contained?: boolean;
  autoFit?: boolean;
  sizeKey?: string;
};

export function Drawer(props: DrawerProps) {
  const titleId = createUniqueId();
  const [drag, setDrag] = createSignal<{ id: number; x: number; width: number } | null>(null);
  const [tables, setTables] = createSignal<ReadonlyMap<HTMLTableElement, number>>(new Map());
  let disposed = false;
  let panel!: HTMLElement;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const actualWidth = () =>
    clampDrawerWidth(
      props.autoFit
        ? (drawerWidths()[props.sizeKey ?? "default"] ?? Math.max(DRAWER_DEFAULT_WIDTH, ...tables().values()))
        : props.width,
      props.availableWidth
    );
  const resize = (width: number) => {
    const key = props.sizeKey ?? "default";
    if (props.autoFit) setDrawerWidths((previous) => ({ ...previous, [key]: width }));
    props.onWidth(width);
  };
  const reportTable = (table: HTMLTableElement, width: number | null) => {
    const update = () => {
      if (disposed) return;
      setTables((previous) => {
        if (previous.get(table) === width || (width === null && !previous.has(table))) return previous;
        const next = new Map(previous);
        if (width === null) next.delete(table);
        else next.set(table, width);
        return next;
      });
    };
    // Child cleanup runs before Drawer cleanup. Do not rerender a closing Show branch.
    if (width === null) queueMicrotask(update);
    else update();
  };
  const tableSizing = untrack(() => props.autoFit) ? reportTable : undefined;
  onMount(() => panel.focus({ preventScroll: true }));
  onCleanup(() => {
    disposed = true;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  return (
    <aside
      id="active-drawer"
      ref={panel}
      class="drawer"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={{ width: `${actualWidth()}px` }}
    >
      <div
        class="drawer-resize"
        role="separator"
        aria-orientation="vertical"
        tabIndex={0}
        aria-label={props.text("resize")}
        aria-controls="active-drawer"
        aria-valuemin={Math.min(DRAWER_DEFAULT_WIDTH, props.availableWidth)}
        aria-valuemax={props.availableWidth}
        aria-valuenow={actualWidth()}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({ id: event.pointerId, x: event.clientX, width: actualWidth() });
        }}
        onPointerMove={(event) => {
          const current = drag();
          if (current?.id === event.pointerId)
            resize(clampDrawerWidth(current.width + current.x - event.clientX, props.availableWidth));
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
          setDrag(null);
        }}
        onLostPointerCapture={() => setDrag(null)}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 32 : 8;
          const next =
            event.key === "ArrowLeft"
              ? actualWidth() + step
              : event.key === "ArrowRight"
                ? actualWidth() - step
                : event.key === "Home"
                  ? DRAWER_DEFAULT_WIDTH
                  : event.key === "End"
                    ? props.availableWidth
                    : null;
          if (next === null) return;
          event.preventDefault();
          resize(clampDrawerWidth(next, props.availableWidth));
        }}
      />
      <header class="drawer-header">
        <h2 id={titleId} title={props.title}>
          {props.titleIcon}
          <span>{props.title}</span>
        </h2>
        <button
          type="button"
          class="icon-button round"
          aria-label={props.text("close")}
          title={props.text("close")}
          onClick={() => props.onClose()}
        >
          <Icon name="close" />
        </button>
      </header>
      <Show when={props.confirmDiscard}>
        <StatusMessage
          decision
          level="warning"
          source="drawer-discard"
          actions={[
            {
              id: "keep",
              label: props.text("keep"),
              run: () => {
                props.onKeep();
                panel.focus({ preventScroll: true });
              }
            },
            { id: "discard", label: props.text("discard"), run: props.onDiscard, danger: true }
          ]}
        >
          {props.text("unsaved")}
        </StatusMessage>
      </Show>
      <div class="drawer-body" classList={{ "drawer-body--contained": props.contained }}>
        <DrawerTableSizing.Provider value={tableSizing}>{props.children}</DrawerTableSizing.Provider>
      </div>
      <Show when={props.footerVisible}>
        <footer class="drawer-footer">{props.footer}</footer>
      </Show>
    </aside>
  );
}
