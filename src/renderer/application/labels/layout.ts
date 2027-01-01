import {
  labelFields,
  partLimits,
  type LabelPart,
  type PartKind,
  type LabelTemplate,
  type LabelField
} from "../../../shared/application/label-templates";
import type { LabelSource } from "./sources";
import type { LabelText } from "./text";

export type Paper = Pick<LabelTemplate, "ml" | "width" | "height">;
export type PrintMode = "color" | "gray" | "mono";
export type Draft = {
  source: LabelSource | null;
  layout: LabelTemplate;
  template?: LabelTemplate;
  manual?: boolean;
};
export const formats: Paper[] = [
  [10, 55, 30],
  [30, 70, 35],
  [60, 75, 42],
  [100, 80, 45],
  [120, 85, 50],
  [250, 95, 60],
  [500, 110, 70],
  [1000, 130, 80]
].map(([ml, width, height]) => ({ ml: ml!, width: width!, height: height! }));
export const formatFor = (ml: number | null) => formats.find((f) => f.ml === ml) ?? formats[2]!;
export const graphics = new Set<PartKind>(["qr", "symbol", "logo"]);
export const isField = (k: PartKind): k is LabelField => k !== "frei" && !graphics.has(k);
export const allowed = (source: LabelSource | null, k: PartKind) =>
  k === "qr" ? !!source?.qr : !isField(k) || !source || Object.hasOwn(source.fields, k);
export const visibleItems = (draft: Draft) =>
  draft.layout.items.filter((p) => allowed(draft.source, p.k) || p.payload);
export const fieldChoices = (source: LabelSource | null) =>
  [...labelFields, "logo" as const].filter((k) => allowed(source, k));
export function partName(k: PartKind, source: LabelSource | null, t: LabelText) {
  return t(
    k === "dosierung" && source?.kind === "premix"
      ? "share"
      : k === "menge" && source?.kind === "recipe"
        ? "target"
        : k
  );
}
export function size(k: PartKind, v: number) {
  const [lo, hi] = partLimits(k);
  return Math.max(lo, Math.min(hi, Math.round(v * 2) / 2));
}
export function preset(source: LabelSource | null, paper: Paper, all = false): LabelTemplate {
  const { width, height } = paper;
  const scale = Math.min(width / 70, height / 40);
  const x0 = (width - 70 * scale) / 2,
    y0 = (height - 40 * scale) / 2;
  const items: LabelPart[] = [];
  function add(k: PartKind, x: number, y: number, sz: number, bold = false) {
    if (all || allowed(source, k))
      items.push({ k, id: k, x: x * scale + x0, y: y * scale + y0, size: size(k, sz * scale), bold });
  }
  add("logo", 4, 2.1, 4.2);
  if (Object.hasOwn(source?.fields ?? {}, "charge") || all) add("charge", 42.3, 2.9, 7);
  else add("art", 54, 2.7, 8, true);
  if (all) {
    add("art", 4, 6.7, 7);
    add("hersteller", 4, 21.8, 7);
    add("dosierung", 25, 25, 8, true);
  }
  add("name", 4, 10, 13, true);
  add("qr", 46.5, 12, 21);
  switch (all ? "liquid" : source?.kind) {
    case "recipe":
    case "liquid":
      add("nikotin", 4, 18.3, 8, true);
      add("verhaeltnis", 17, 18.3, 8, true);
      add("menge", 35.8, 18.3, 8, true);
      add("datum", 4, 25, 8.25, true);
      add("reif", 25, 25, 8.25, true);
      add("reifetage", 4, 34.2, 7, true);
      if (all || !source?.fields.reifetage) add("notiz", 4, 34.2, 7);
      break;
    case "premix":
      add("art", 4, 18.3, 9, true);
      add("menge", 31, 18.3, 9, true);
      add("datum", 4, 25, 8.25, true);
      add("dosierung", 25, 25, 8.25, true);
      break;
    case "ingredient":
      if (source?.fields.verhaeltnis && !source.fields.dosierung) {
        add("nikotin", 4, 18.3, 8, true);
        add("verhaeltnis", source?.fields.nikotin ? 17 : 4, 18.3, 8, true);
        add("menge", 35.8, 18.3, 8, true);
        add("datum", 4, 25, 8.25, true);
        add("hersteller", 4, 34.2, 7);
      } else {
        add("hersteller", 4, 18, 9);
        add("menge", 31, 18, 9, true);
        add("dosierung", 4, 26.5, 9, true);
      }
  }

  return { ...paper, title: "", items: source || all ? items : [], color: source ? "#536ee5" : null };
}
// Reserve space for the next field on the same row. Only the initial layout
// adapts to string length. User-sized parts and intentional overlaps stay put.
export function initialLayout(source: LabelSource, paper: Paper, t: LabelText) {
  const layout = preset(source, paper);
  for (const p of layout.items) {
    if (graphics.has(p.k)) continue;
    const b = bounds(p, source, t);
    const right = layout.items.reduce((edge, item) => {
      const other = bounds(item, source, t);
      return other.x > p.x && other.y < b.y + b.h && b.y < other.y + other.h ? Math.min(other.x, edge) : edge;
    }, paper.width);
    const room = right - p.x - 0.8;
    if (b.w > room) p.size = size(p.k, Math.floor(((p.size * room) / b.w) * 2) / 2);
    if (p.k === "charge" || (p.k === "art" && p.x > paper.width / 2)) {
      p.x = Math.max(paper.width * 0.4, paper.width - bounds(p, source, t).w - 2);
    }
  }
  return layout;
}
export function bindTemplate(template: LabelTemplate, source: LabelSource | null): Draft {
  const layout = structuredClone(template);
  for (const p of layout.items) if (isField(p.k)) delete p.text;
  return { source, layout, template: template.title ? template : undefined, manual: true };
}
export function storedTemplate(layout: LabelTemplate): LabelTemplate {
  const result = structuredClone(layout);
  result.title = result.title.trim();
  for (const p of result.items) if (isField(p.k)) delete p.text;
  return result;
}
export function value(p: LabelPart, src: LabelSource | null) {
  return p.text ?? (isField(p.k) ? src?.fields[p.k] : "") ?? "";
}
function hint(p: LabelPart, t: LabelText) {
  if (!isField(p.k)) return "";
  if (p.k === "charge") return t("numberHint");
  if (p.k === "reifetage") return t("daysHint");
  if (p.k === "dosierung") return "0 %";
  if (p.k === "datum" || p.k === "reif") return t("dateHint");
  if (p.k === "menge") return "0 ml";
  if (p.k === "nikotin") return "0 mg/ml";
  return t(p.k);
}
export const font = "Arial, 'Liberation Sans', sans-serif";
const pt = (n: number) => (n * 25.4) / 72;
let ctx: CanvasRenderingContext2D | null;
function length(t: string, h: number, bold?: boolean, italic = false) {
  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return t.length * h * 0.55;
  ctx.font = (italic ? "italic " : "") + (bold ? "700" : "400") + " 100px " + font;
  return (ctx.measureText(t).width * h) / 100;
}
export type Box = { x: number; y: number; w: number; h: number };
export function bounds(p: LabelPart, src: LabelSource | null, t: LabelText) {
  const { x, y, k, size: s } = p;
  const text = value(p, src),
    em = pt(s);
  const cap = k === "dosierung" || k === "datum" || k === "reif" ? partName(k, src, t).toUpperCase() : "";
  const prefix = k === "charge" || k === "reifetage" ? t(k) + "  " : "";
  const placeholder = !text.trim() ? hint(p, t) : "";
  const tw = Math.max(1, length(placeholder || text, em, p.bold, p.italic));
  const lead = prefix ? length(prefix, em) : 0,
    dy = cap ? em * 0.86 : 0;
  const w = graphics.has(k)
    ? s * (k === "logo" ? 5 : 1)
    : Math.max(tw + lead, cap ? length(cap, em * 0.63, true) : 0);
  return {
    x,
    y,
    w,
    h: graphics.has(k) ? s : em * 1.12 + dy,
    em,
    cap,
    text,
    prefix,
    placeholder,
    lead,
    dy,
    tw
  };
}
export function overlap(b: Box, a: Box, g = 0) {
  return b.x < a.x + a.w + g && a.x < b.x + b.w + g && b.y < a.y + a.h + g && a.y < b.y + b.h + g;
}
export const stripe = (l: LabelTemplate) => (l.color ? Math.min(l.width * 0.03, l.height * 0.053) : 0);
export function validPosition(b: Box, l: Paper) {
  return b.x >= 0 && b.x + b.w <= l.width + 0.001 && b.y >= 0 && b.y + b.h <= l.height + 0.001;
}
export function position(p: LabelPart, draft: Draft, t: LabelText, x: number, y: number) {
  const { width, height } = draft.layout,
    b = bounds(p, draft.source, t);
  p.x = Math.max(0.2, Math.min(Math.round(x * 10) / 10, width - b.w - 0.2));
  p.y = Math.max(0.2, Math.min(Math.round(y * 10) / 10, height - b.h - 0.2));
}
export function resizePaper(draft: Draft, paper: Paper, t: LabelText): Draft {
  const next = { ...draft, layout: structuredClone(draft.layout) };
  const old = draft.layout;
  const scale = (f: Paper) => Math.min(f.width / 70, f.height / 40);
  const factor = scale(paper) / scale(old);
  Object.assign(next.layout, paper);
  next.manual = true;
  for (const p of next.layout.items) {
    const x = (p.x - old.width / 2) * factor + paper.width / 2,
      y = (p.y - old.height / 2) * factor + paper.height / 2;
    p.size = size(p.k, p.size * factor);
    position(p, next, t, x, y);
  }
  return next;
}
export function newPart(draft: Draft, k: PartKind, t: LabelText): LabelPart {
  const { layout: l, source } = draft;
  const item =
    preset(source, l).items.find((p) => p.k === k) ?? preset(source, l, true).items.find((p) => p.k === k);
  if (item) return item;
  const s = Math.min(l.width / 70, l.height / 40);
  const p: LabelPart = {
    id: crypto.randomUUID(),
    k,
    x: Math.max(3, stripe(l) + 1),
    y: l.height - 5,
    size: size(k, 8 * s)
  };
  if (k === "frei") p.text = t("frei");
  else {
    p.x = Math.max(2, l.width - p.size - 3);
    p.y = 2;
  }
  const occupied = visibleItems(draft).map((i) => bounds(i, source, t));
  const base = bounds(p, source, t);
  const fit = (b: Box) => validPosition(b, l) && !occupied.some((a) => overlap(a, b, 0.5));
  if (!fit(base)) {
    for (let y = l.height - base.h - 1; y >= 0; y -= 0.5) {
      for (let x = Math.ceil(stripe(l) + 1); x + base.w <= l.width - 0.5; x += 0.5) {
        if (fit({ ...base, x, y })) {
          p.x = x;
          p.y = y;
          return p;
        }
      }
    }
    position(p, draft, t, p.x, p.y);
  }
  return p;
}
