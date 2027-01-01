import { untrack, createEffect, createMemo, createSignal, onMount, onCleanup, Show } from "solid-js";
import { paperLimits, type LabelPart } from "../../../shared/application/label-templates";
import { observeResize } from "../../components/observeResize";
import type { LabelEditor } from "./editor";
import { bounds, font, graphics, partName, value, type Draft } from "./layout";
import { tones, type draw } from "./draw";
import { Measure } from "./controls";
import { Glyph } from "./icons";
import type { LabelText } from "./text";

type Drag = {
  id: number;
  start: Draft;
  part: LabelPart;
  resize: boolean;
  dragged: boolean;
  x: number;
  y: number;
  scale: number;
};

function Ruler(props: { editor: LabelEditor; t: LabelText; dimension: "width" | "height" }) {
  const ed = untrack(() => props.editor);
  let start: Draft;
  const limits = untrack(() => paperLimits[props.dimension]);
  function apply(n: number) {
    const { width, height, ml } = start.layout;
    ed.paper({ width, height, ml, [props.dimension]: n }, start, false);
  }
  return (
    <div class={"label-ruler ruler-" + props.dimension}>
      <Measure
        label={props.t(props.dimension)}
        hint={props.t("dimension", { min: limits[0], max: limits[1] })}
        unit="mm"
        range={limits}
        value={ed.layout()[props.dimension]}
        start={() => {
          start = ed.draft();
        }}
        preview={apply}
        commit={(n) => {
          apply(n);
          ed.checkpoint(start);
        }}
        cancel={() => {
          if (start) ed.cancel(start);
        }}
      />
    </div>
  );
}

export function LabelCanvas(props: {
  editor: LabelEditor;
  t: LabelText;
  drawing: ReturnType<typeof draw>;
  pixels: number;
  scale: (n: number) => void;
}) {
  const ed = untrack(() => props.editor),
    t = untrack(() => props.t);
  let area!: HTMLDivElement, plate!: HTMLDivElement;
  const [space, setSpace] = createSignal({ w: 800, h: 480 });
  onMount(() => {
    const measure = () => setSpace({ w: area.clientWidth, h: area.clientHeight });
    measure();
    onCleanup(observeResize([area], measure));
  });
  const { layout } = ed;
  createEffect(() => {
    const { w, h } = space();
    const fit = Math.min((w - 142) / layout().width, (h - 100) / layout().height, 950 / layout().width);
    props.scale(Math.max(0.8, fit) * ed.zoom());
  });
  const px = (mm: number) => mm * props.pixels + "px";
  const [over, setOver] = createSignal<string | null>(null);
  createEffect(() => {
    ed.serial();
    setOver(null);
  });
  const removable = createMemo(() => ed.visible().find((i) => i.id === (over() ?? ed.active())));
  const box = (p: LabelPart) => bounds(p, ed.source(), t);
  let drag: Drag | undefined;
  function pointerItem(e: PointerEvent) {
    return e.target instanceof Element
      ? (e.target.closest("[data-id]")?.getAttribute("data-id") ?? null)
      : null;
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag || !(e.target instanceof Element) || e.target.closest("button,input")) return;
    const resize = !!e.target.closest("[data-handle]");
    const id = resize ? ed.active() : pointerItem(e);
    e.preventDefault();
    ed.endEdit();
    plate.focus({ preventScroll: true });
    ed.focus(id);
    const p = ed.part();
    if (!p) return;
    plate.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      start: ed.draft(),
      part: p,
      resize,
      dragged: false,
      x: e.clientX,
      y: e.clientY,
      scale: props.pixels
    };
  }
  function move(e: PointerEvent) {
    if (!drag) {
      if (e.target instanceof Element && !e.target.closest("button,input,[data-handle]"))
        setOver(pointerItem(e));
      return;
    }
    if (drag.id !== e.pointerId) return;
    const dx = (e.clientX - drag.x) / drag.scale,
      dy = (e.clientY - drag.y) / drag.scale;
    if (!drag.dragged && Math.hypot(dx, dy) * drag.scale < 3) return;
    drag.dragged = true;
    const { part } = drag;
    if (drag.resize) {
      const b = box(part);
      const delta = Math.abs(dx) > Math.abs(dy) ? dx / b.w : dy / b.h;
      ed.resize(part.size * (1 + delta), false, part);
    } else ed.move(part.x + dx, part.y + dy, false);
  }
  function finish(e: PointerEvent, cancel = false) {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = undefined;
    if (plate.hasPointerCapture(e.pointerId)) plate.releasePointerCapture(e.pointerId);
    if (cancel) ed.cancel(d.start);
    else if (d.dragged) ed.checkpoint(d.start);
    else if (!d.resize && !graphics.has(d.part.k)) ed.startEdit();
  }
  function keys(e: KeyboardEvent) {
    if (drag || ed.editing() || e.target !== plate) return;
    const p = ed.part(),
      d = e.shiftKey ? 1 : 0.1;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") ed.restore(e.shiftKey);
    else if (e.key === "Escape") ed.focus(null);
    else if (!p) return;
    else if (e.key === "Delete" || e.key === "Backspace") ed.remove(p.id);
    else if (e.key === "Enter") ed.startEdit();
    else if (e.key === "ArrowRight") ed.move(p.x + d, p.y);
    else if (e.key === "ArrowLeft") ed.move(p.x - d, p.y);
    else if (e.key === "ArrowDown") ed.move(p.x, p.y + d);
    else if (e.key === "ArrowUp") ed.move(p.x, p.y - d);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function focusText(field: HTMLInputElement) {
    queueMicrotask(() => {
      if (field.isConnected) {
        field.focus({ preventScroll: true });
        field.select();
      }
    });
  }
  return (
    <div class="label-workspace" ref={area}>
      <div class="label-board" style={{ width: px(layout().width), height: px(layout().height) }}>
        <Ruler editor={ed} t={t} dimension="width" />
        <Ruler editor={ed} t={t} dimension="height" />
        <div
          class="label-plate"
          ref={plate}
          tabindex="0"
          role="group"
          aria-label={t("label")}
          onKeyDown={keys}
          onPointerDown={down}
          onPointerMove={move}
          onPointerLeave={() => setOver(null)}
          onPointerUp={(e) => finish(e)}
          onPointerCancel={(e) => finish(e, true)}
          onLostPointerCapture={(e) => finish(e, true)}
        >
          {props.drawing.svg}
          <Show when={ed.editing() && ed.part()}>
            {(selected) => {
              const p = () => selected(),
                b = createMemo(() => box(p()));
              return (
                <input
                  ref={focusText}
                  class="label-inline"
                  aria-label={partName(p().k, ed.source(), t)}
                  maxLength={96}
                  value={value(p(), ed.source())}
                  style={{
                    left: px(b().x + b().lead),
                    top: px(b().y + b().dy),
                    width: px(Math.min(layout().width - b().x - b().lead, Math.max(4, b().tw + 1))),
                    height: px(b().em * 1.12),
                    "font-family": font,
                    "font-size": px(b().em),
                    "font-weight": p().bold ? 700 : 400,
                    "font-style": p().italic ? "italic" : "normal",
                    color: tones(p(), ed.mode()).ink
                  }}
                  onInput={(e) => ed.patch({ text: e.currentTarget.value }, false)}
                  onBlur={() => ed.endEdit()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      ed.endEdit(e.key === "Escape");
                      plate.focus({ preventScroll: true });
                    }
                  }}
                />
              );
            }}
          </Show>
          <Show when={removable()}>
            {(p) => {
              const name = () => t("remove", { name: partName(p().k, ed.source(), t) });
              return (
                <button
                  class="label-remove"
                  title={name()}
                  aria-label={name()}
                  style={{ left: px(Math.min(layout().width, p().x + box(p()).w)), top: px(p().y) }}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => ed.remove(p().id)}
                >
                  <Glyph name="close" />
                </button>
              );
            }}
          </Show>
        </div>
      </div>
    </div>
  );
}
