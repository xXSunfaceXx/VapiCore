import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import type { LabelKey } from "../labels";
import {
  moveTableColumn,
  orderedColumnIds,
  setColumnVisible,
  visibleColumnIds,
  type ColumnDefinition,
  type TableLayout
} from "../table-layout";

export type TableColumnsProps = {
  columns: readonly (ColumnDefinition & { label: string })[];
  layout: TableLayout;
  onLayout: (layout: TableLayout) => void;
  text: (key: LabelKey) => string;
  reorderable?: boolean;
};

export function TableColumnsPanel(props: TableColumnsProps) {
  let panel: HTMLElement | undefined;
  let stopPointerDrag: (() => void) | undefined;
  const [dragged, setDragged] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<string | null>(null);
  const ordered = createMemo(() =>
    orderedColumnIds(props.columns, props.reorderable === false ? [] : props.layout.order)
  );
  const visible = () => visibleColumnIds(props.columns, props.layout);
  const move = (source: string, target: string) => {
    if (props.reorderable === false) return;
    const next = moveTableColumn(props.columns, props.layout, source, target);
    if (next !== props.layout) props.onLayout(next);
  };
  const moveOver = (source: string, row: HTMLElement, clientY: number) => {
    const target = row.dataset.columnId;
    if (!target || target === source || !panel?.contains(row)) return;
    const bounds = row.getBoundingClientRect();
    const downward = ordered().indexOf(source) < ordered().indexOf(target);
    if (downward ? clientY < bounds.top + bounds.height / 2 : clientY > bounds.top + bounds.height / 2)
      return;
    setDropTarget(target);
    move(source, target);
  };
  const startPointerDrag = (event: PointerEvent, id: string, handle: HTMLButtonElement) => {
    if (props.reorderable === false || event.button !== 0) return;
    event.preventDefault();
    stopPointerDrag?.();
    handle.focus({ preventScroll: true });
    const { pointerId, clientX, clientY } = event;
    const initialOrder = [...props.layout.order];
    const update = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      if (!dragged() && Math.hypot(next.clientX - clientX, next.clientY - clientY) < 4) return;
      next.preventDefault();
      setDragged(id);
      const row = document
        .elementFromPoint(next.clientX, next.clientY)
        ?.closest<HTMLElement>("li[data-column-id]");
      if (row) moveOver(id, row, next.clientY);
      handle.focus({ preventScroll: true });
    };
    const cleanUp = () => {
      window.removeEventListener("pointermove", update);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      setDragged(null);
      setDropTarget(null);
      stopPointerDrag = undefined;
    };
    const cancel = () => {
      const moved = dragged();
      cleanUp();
      if (moved) props.onLayout({ ...props.layout, order: initialOrder });
    };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      update(next);
      cleanUp();
      handle.focus({ preventScroll: true });
    };
    stopPointerDrag = cancel;
    handle.setPointerCapture?.(pointerId);
    window.addEventListener("pointermove", update);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
  };
  onCleanup(() => stopPointerDrag?.());
  return (
    <section class="table-columns-panel" ref={panel}>
      <Show when={props.reorderable !== false}>
        <p class="panel-help">{props.text("columnSettingsHelp")}</p>
      </Show>
      <ul>
        <For each={ordered()}>
          {(id, index) => (
            <li
              data-column-id={id}
              classList={{
                "is-dragging": dragged() === id,
                "is-drop-target": dropTarget() === id && dragged() !== id
              }}
              onDragOver={(event) => {
                if (!dragged()) return;
                event.preventDefault();
                moveOver(dragged()!, event.currentTarget, event.clientY);
              }}
              onDrop={(event) => {
                if (!dragged()) return;
                event.preventDefault();
                setDragged(null);
                setDropTarget(null);
              }}
            >
              <Show when={props.reorderable !== false}>
                <button
                  type="button"
                  class="column-drag-handle"
                  title={props.text("columnSettingsHelp")}
                  aria-label={
                    props.text("moveColumn") +
                    ": " +
                    (props.columns.find((column) => column.id === id)?.label ?? id)
                  }
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  draggable
                  onPointerDown={(event) => startPointerDrag(event, id, event.currentTarget)}
                  onKeyDown={(event) => {
                    if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                    event.preventDefault();
                    const target = ordered()[index() + (event.key === "ArrowUp" ? -1 : 1)];
                    if (target) {
                      move(id, target);
                      event.currentTarget.focus({ preventScroll: true });
                    }
                  }}
                  onDragStart={(event) => {
                    if (stopPointerDrag) {
                      event.preventDefault();
                      return;
                    }
                    setDragged(id);
                    event.dataTransfer?.setData("application/x-vapicore-column", id);
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    setDragged(null);
                    setDropTarget(null);
                  }}
                />
              </Show>
              <label
                class="column-visibility"
                onMouseDown={(event) => {
                  if (event.button !== 0 || event.target instanceof HTMLInputElement) return;
                  const input = event.currentTarget.querySelector("input");
                  if (!input || input.disabled) return;
                  event.preventDefault();
                  input.focus({ preventScroll: true });
                }}
              >
                <span
                  class="column-move-label"
                  title={props.columns.find((column) => column.id === id)?.label}
                >
                  {props.columns.find((column) => column.id === id)?.label}
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={props.columns.find((column) => column.id === id)?.label ?? id}
                  checked={visible().includes(id)}
                  disabled={visible().length === 1 && visible()[0] === id}
                  onChange={(event) =>
                    props.onLayout(
                      setColumnVisible(props.columns, props.layout, id, event.currentTarget.checked)
                    )
                  }
                />
              </label>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
