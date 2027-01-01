import { createSignal, createMemo, onCleanup } from "solid-js";
import {
  maxLabelParts,
  partLimits,
  type LabelPart,
  type PartKind,
  type LabelTemplate
} from "../../../shared/application/label-templates";
import type { LabelSession } from "./entry";
import type { LabelSource } from "./sources";
import type { LabelKey, LabelText } from "./text";
import {
  preset,
  initialLayout,
  formatFor,
  visibleItems,
  position,
  resizePaper,
  newPart,
  bindTemplate,
  graphics,
  size,
  type Draft,
  type Paper,
  type PrintMode
} from "./layout";
import { createQr } from "./draw";

type SessionData = { draft: Draft; mode: PrintMode; copies: number };
const empty = (): Draft => ({ source: null, layout: preset(null, formatFor(null)) });
export function createLabelEditor(session: LabelSession, t: LabelText, notice: (key: LabelKey) => void) {
  const prior = session.draft as SessionData | undefined;
  const [draft, setDraft] = createSignal(prior?.draft ?? empty());
  const [mode, setMode] = createSignal<PrintMode>(prior?.mode ?? "color");
  const [copies, setCopies] = createSignal(prior?.copies ?? 1);
  const [active, select] = createSignal<string | null>(null);
  const [zoom, setZoom] = createSignal(1);
  const [editing, setEditing] = createSignal(false);
  const [serial, resetHover] = createSignal(0);
  onCleanup(() => {
    session.draft = { draft: draft(), mode: mode(), copies: copies() } satisfies SessionData;
  });
  const layout = () => draft().layout;
  const source = () => draft().source;
  const visible = createMemo(() => visibleItems(draft()));
  const part = createMemo(() => visible().find((i) => i.id === active()));
  const qrPayload = createMemo(() => {
    const qr = visible().find((p) => p.k === "qr");
    return qr ? qr.payload || source()?.qr : null;
  });
  const qr = createMemo(() => createQr(qrPayload()));
  const undo: Draft[] = [],
    redo: Draft[] = [];
  const [history, setHistory] = createSignal({ undo: false, redo: false });
  const sync = () => setHistory({ undo: !!undo.length, redo: !!redo.length });
  function checkpoint(before: Draft) {
    if (before === draft()) return;
    undo.push(before);
    if (undo.length > 60) undo.shift();
    redo.length = 0;
    sync();
  }
  function focus(id: string | null) {
    select(id);
    resetHover((n) => n + 1);
  }
  function reset(next: Draft) {
    setEditing(false);
    focus(null);
    setDraft(next);
    setZoom(1);
  }
  function replace(next: Draft) {
    const previous = draft();
    reset(next);
    checkpoint(previous);
  }
  function restore(forward = false) {
    const target = (forward ? redo : undo).pop();
    if (!target) return;
    (forward ? undo : redo).push(draft());
    reset(target);
    sync();
  }
  function update(changes: Partial<LabelTemplate>, record = true) {
    const before = draft();
    setDraft({ ...before, layout: { ...before.layout, ...changes } });
    if (record) checkpoint(before);
  }
  function patch(changes: Partial<LabelPart>, record = true) {
    const p = part();
    if (!p) return;
    update({ items: layout().items.map((i) => (i === p ? { ...p, ...changes } : i)) }, record);
  }
  function add(k: PartKind, extra: Partial<LabelPart> = {}) {
    const existing = layout().items.find((i) => i.k === k);
    if (existing && k !== "frei" && k !== "symbol") {
      focus(existing.id);
      if (k === "qr") update({ items: layout().items.map((i) => (i === existing ? { ...i, ...extra } : i)) });
      return;
    }
    if (layout().items.length >= maxLabelParts) return notice("maxParts");
    const added = { ...newPart(draft(), k, t), ...extra };
    update({ items: [...layout().items, added] });
    focus(added.id);
    if (k === "frei" || (!source() && !graphics.has(k))) startEdit();
  }
  function remove(id: string) {
    if (!layout().items.some((i) => i.id === id)) return;
    endEdit();
    focus(null);
    update({ items: layout().items.filter((i) => i.id !== id) });
  }
  function move(x: number, y: number, record = true) {
    const p = part();
    if (!p) return;
    const moved = { ...p };
    position(moved, draft(), t, x, y);
    if (moved.x !== p.x || moved.y !== p.y) patch(moved, record);
  }
  function sizeRange(p: LabelPart): [number, number] {
    const [min, max] = partLimits(p.k);
    if (!graphics.has(p.k)) return [min, max];
    const room = Math.min(layout().height - 0.4, (layout().width - 0.4) / (p.k === "logo" ? 5 : 1));
    return [min, Math.max(min, Math.min(max, Math.floor(room * 2) / 2))];
  }
  function resize(n: number, record = true, anchor = part()) {
    const p = part();
    if (!p || !anchor || !Number.isFinite(n)) return;
    const value = Math.min(sizeRange(p)[1], size(p.k, n));
    if (value === p.size) return;
    const next = { ...p, size: value };
    position(next, draft(), t, anchor.x, anchor.y);
    patch(next, record);
  }
  let textStart: Draft | undefined;
  function startEdit() {
    const p = part();
    if (!p || graphics.has(p.k) || editing()) return;
    textStart = draft();
    setEditing(true);
  }
  function endEdit(cancel = false) {
    if (!editing() || !textStart) return;
    const before = textStart;
    textStart = undefined;
    setEditing(false);
    if (cancel) setDraft(before);
    else checkpoint(before);
  }
  function load(next: LabelSource, fromContext = false) {
    const { layout, source, manual, template } = draft();
    if (!fromContext && (template || (!source && layout.items.length))) {
      const bound = bindTemplate(layout, next);
      replace({ ...bound, template });
      if (visible().length < layout.items.length) notice("unbound");
    } else
      replace({
        source: next,
        layout: initialLayout(
          next,
          !fromContext && !source && manual
            ? { width: layout.width, height: layout.height, ml: layout.ml }
            : formatFor(next.ml),
          t
        )
      });
  }
  function useTemplate(template: LabelTemplate) {
    replace(bindTemplate(template, source()));
    if (visible().length < template.items.length) notice("unbound");
  }
  function paper(next: Paper, base = draft(), record = true) {
    const resized = resizePaper(base, next, t);
    if (record) replace(resized);
    else {
      setDraft(resized);
      setZoom(1);
    }
  }
  // A local undo restores the artwork, never the older database revision of this template.
  function associate(template: LabelTemplate | undefined) {
    const current = draft();
    const bind = (previous: Draft): Draft => ({
      ...previous,
      template,
      layout: { ...previous.layout, title: template?.title ?? "" }
    });
    for (const history of [undo, redo]) {
      for (let i = history.length - 1; i >= 0; i--) {
        const previous = history[i]!;
        if (previous.source !== current.source || previous.template !== current.template) break;
        history[i] = bind(previous);
      }
    }
    setDraft(bind(current));
  }
  return {
    draft,
    layout,
    source,
    mode,
    setMode,
    copies,
    setCopies,
    zoom,
    setZoom,
    active,
    part,
    visible,
    qr,
    serial,
    focus,
    editing,
    startEdit,
    endEdit,
    update,
    patch,
    add,
    remove,
    move,
    resize,
    sizeRange,
    load,
    paper,
    useTemplate,
    restore,
    history,
    checkpoint,
    cancel: (initial: Draft) => setDraft(initial),
    clear: () => replace(empty()),
    saved: (template: LabelTemplate) => associate(template),
    deleted: (title: string) => {
      if (draft().template?.title === title) associate(undefined);
    }
  };
}
export type LabelEditor = ReturnType<typeof createLabelEditor>;
