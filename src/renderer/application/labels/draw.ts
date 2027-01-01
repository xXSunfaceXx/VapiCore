import QR from "qrcode";
import { findBundledCategoryIcon } from "../../../shared/category-catalog";
import type { LabelPart } from "../../../shared/application/label-templates";
import type { LabelText, LabelKey } from "./text";
import {
  font,
  bounds,
  stripe,
  validPosition,
  overlap,
  visibleItems,
  type Draft,
  type PrintMode
} from "./layout";
// VapiCore, paths from assets/vapicore.svg (Vapimoji).
const logoPaths = [
  "m 260.16802,0.05887525 c 146.764,-3.05900005 268.2,113.47699475 271.185,260.24299475 2.985,146.766 -113.612,268.143 -260.38,271.054 -146.662,2.908 -267.9339964,-113.588 -270.91699644,-260.249 C -2.9259764,124.44587 113.50802,3.1158752 260.16802,0.05887525 Z",
  "m 50.247023,155.58387 c 2.08,3.462 8.655,20.44 10.404,24.739 l 21.676,53.293 67.853997,166.872 c 9.652,23.829 19.394,50.812 29.664,74.041 8.347,-17.809 16.351,-38.35 24.01,-56.595 l 27.685,-64.538 c 5.796,-13.737 12.284,-31.495 18.889,-44.563 1.71,8.029 3.396,15.495 6.219,23.223 21.87,59.874 76.79,97.916 140.055,98.758 20.764,0.01 33.615,-2.586 53.256,-8.269 -5.966,7.635 -15.001,16.415 -22.261,22.868 -28.217,25.525 -62.031,44.072 -98.722,54.148 -62.366,16.715 -128.818,7.956 -184.723,-24.347 -54.929997,-32.064 -95.207997,-84.266 -112.289997,-145.532 -12.71,-46.267 -11.313,-95.274 4.012,-140.742 3.436,-10.246 8.892,-23.962 14.272,-33.356 z",
  "m 258.93502,23.983876 c 17.413,-0.485 35.395,0.551 52.482,4.122 -15.988,35.826 -31.455,75.256994 -46.624,111.660994 l -83.883,200.577 c -4.57,-9.821 -8.865,-20.862 -12.913,-30.965 l -55.473,-136.662 -17.254997,-42.588 c -3.183,-7.959 -6.687,-17.558 -10.234,-25.236 1.463,-1.607 2.935,-3.207 4.415,-4.8 C 134.05502,52.171876 193.81702,26.333876 258.93502,23.983876 Z",
  "m 485.13802,164.63287 c 4.997,6.054 13.09,32.35 15.322,40.896 15.34,58.714 7.059,126.18 -23.875,178.613 -5.595,-8.339 -10.421,-17.006 -16.03,-25.205 -4.996,3.188 -9.395,6.341 -14.712,9.081 -34.062,17.554 -72.739,15.085 -104.413,-5.832 -1.683,-1.215 -3.35,-2.453 -4.999,-3.713 -43.013,-33.253 -50.638,-98.201 -17.594,-140.944 23.205,-30.017 58.21,-43.739 95.725,-38.2 18.315,2.704 32.208,9.823 46.538,21.079 z",
  "m 360.88302,43.025876 c 11.087,4.99 22.984,11.174 33.316,17.565 30.644,18.954 66.036,54.105994 81.811,86.837994 -15.382,-9.504 -34.3,-15.598 -52.042,-18.523 -35.612,-6.721 -77.628,2.771 -107.926,22.434 3.947,-10.748 9.347,-22.576 13.751,-33.263 10.221,-25.075994 20.584,-50.092994 31.09,-75.050994 z"
];

export function createQr(payload: string | null | undefined) {
  if (!payload) return null;
  const matrix = QR.create(payload, { errorCorrectionLevel: "M" }).modules;
  const { size } = matrix;
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!matrix.get(y, x)) continue;
      const start = x;
      while (x + 1 < size && matrix.get(y, x + 1)) x++;
      const width = x - start + 1;
      path += "M" + (start + 4) + " " + (y + 4) + "h" + width + "v1h-" + width + "z";
    }
  }
  return { path, count: size + 8 };
}

type QrShape = NonNullable<ReturnType<typeof createQr>>;
const rgb = (hex: string) =>
  hex
    .slice(1)
    .match(/../g)!
    .map((value) => parseInt(value, 16));
function brightness(hex: string) {
  const [r = 0, g = 0, b = 0] = rgb(hex);
  return Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
}
function outputColor(hex: string, mode: PrintMode) {
  if (!hex || mode === "color") return hex;
  const level = brightness(hex);
  if (mode === "mono") return level < 128 ? "#000000" : "#ffffff";
  return "#" + level.toString(16).padStart(2, "0").repeat(3);
}
// The label, inline text editor and print copies share the same output colors.
export function tones(p: LabelPart, mode: PrintMode) {
  const bg = p.bg && outputColor(p.bg, mode);
  if (mode === "mono") {
    const ink = bg === "#000000" ? "#ffffff" : "#000000";
    return { ink, soft: ink, bg };
  }
  return {
    ink: outputColor(p.ink || (p.k === "notiz" ? "#505e74" : "#141e30"), mode),
    soft: outputColor(p.ink || "#505e74", mode),
    bg
  };
}
export function draw(
  draft: Draft,
  active: string | null,
  editing: boolean,
  px: number,
  mode: PrintMode,
  t: LabelText,
  qr: QrShape | null
) {
  const { source: src, layout: l } = draft;
  const items = visibleItems(draft);
  const ns = "http://www.w3.org/2000/svg";
  function el<K extends keyof SVGElementTagNameMap>(
    parent: SVGElement | null,
    type: K,
    attrs: Record<string, string | number>,
    t?: string
  ) {
    const e = document.createElementNS(ns, type);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (t !== undefined) e.textContent = t;
    if (parent) parent.append(e);
    return e;
  }
  const { width: w, height: h, color } = l;
  const svg = el(null, "svg", {
    viewBox: "0 0 " + w + " " + h,
    width: w + "mm",
    height: h + "mm",
    "font-family": font,
    "aria-label": t("label") + (src ? " · " + src.name : "")
  });
  el(svg, "rect", { width: w, height: h, fill: "#fff" });
  if (color)
    el(svg, "rect", {
      width: stripe(l),
      height: h,
      fill: mode === "mono" ? "#000000" : outputColor(color, mode)
    });
  const boxes = items.map((p) => bounds(p, src, t));
  const errors = new Set();
  const qrIndex = items.findIndex((p) => p.k === "qr");
  const coveredQr =
    qrIndex >= 0 && boxes.some((b, i) => i !== qrIndex && overlap(b, boxes[qrIndex]!, -0.015));
  let issue: LabelKey | null = null,
    dense = false,
    lightQr = false;
  for (const [i, b] of boxes.entries()) {
    if (!validPosition(b, l)) {
      errors.add(i);
      issue = "outside";
    }
    if (items[i]!.k === "frei" && !b.text.trim()) {
      errors.add(i);
      issue = "missing";
    }
  }
  function text(
    g: SVGElement,
    t: string,
    x: number,
    y: number,
    em: number,
    bold: boolean | undefined,
    fill: string,
    klass = ""
  ) {
    return el(
      g,
      "text",
      { x, y: y + em * 0.9, "font-size": em, "font-weight": bold ? 700 : 400, fill, class: klass },
      t
    );
  }
  // Selecting a part must not change the stacking order in the preview or on paper.
  for (const [i, p] of items.entries()) {
    const b = boxes[i]!,
      selected = p.id === active;
    const { bg, ink, soft } = tones(p, mode);
    const g = el(svg, "g", {
      "data-id": p.id,
      transform: "translate(" + p.x + " " + p.y + ")",
      class: [
        selected ? "selected" : "",
        errors.has(i) ? "danger" : "",
        editing && selected ? "editing" : ""
      ].join(" ")
    });
    if (bg && p.k !== "qr")
      el(g, "rect", { width: b.w, height: b.h, rx: Math.min(b.h * 0.1, 0.6), fill: bg });
    if (p.k === "symbol") {
      const artwork = findBundledCategoryIcon(p.icon ?? "");
      if (!artwork) {
        issue = "unavailable";
        continue;
      }
      const image = el(g, "image", {
        width: p.size,
        height: p.size,
        href: import.meta.env.BASE_URL + artwork.assetPath,
        preserveAspectRatio: "xMidYMid meet"
      });
      if (p.ink || mode !== "color") {
        const id = "tint" + i;
        const filter = el(g, "filter", { id, "color-interpolation-filters": "sRGB" });
        // Keep the tonal detail of multicolour symbols in the selected hue.
        if (p.ink && mode !== "mono")
          el(filter, "feColorMatrix", {
            type: "matrix",
            values:
              rgb(p.ink)
                .map((c) => [0.105, 0.35, 0.045, 0, (0.5 * c) / 255].join(" "))
                .join(" ") + " 0 0 0 1 0"
          });
        if (mode !== "color") el(filter, "feColorMatrix", { type: "saturate", values: 0 });
        if (mode === "mono") {
          const threshold = el(filter, "feComponentTransfer", {});
          for (const channel of ["feFuncR", "feFuncG", "feFuncB"] as const)
            el(threshold, channel, { type: "discrete", tableValues: "0 1" });
        }
        image.setAttribute("filter", "url(#" + id + ")");
      }
    } else if (p.k === "qr") {
      if (!qr) {
        issue = "noQr";
        continue;
      }
      const qrInk = mode === "color" && p.ink ? p.ink : "#000000";
      lightQr = brightness(qrInk) > 145;
      dense = p.size / qr.count < 0.26;
      el(g, "rect", { width: p.size, height: p.size, fill: "#fff" });
      el(g, "path", {
        d: qr.path,
        transform: "scale(" + p.size / qr.count + ")",
        fill: qrInk
      });
    } else if (p.k === "logo") {
      const mark = el(g, "g", { transform: "scale(" + p.size / 531.41 + ")" });
      const markColor = mode === "mono" ? ink : outputColor(p.ink || color || "#536ee5", mode);
      logoPaths.forEach((d, j) =>
        el(mark, "path", {
          d,
          fill: j ? (mode === "mono" && bg === "#000000" ? "#000" : "#fff") : markColor
        })
      );
      text(g, "VAPICORE", p.size * 1.22, p.size * 0.22, p.size * 0.51, true, ink).setAttribute(
        "letter-spacing",
        String(p.size * 0.036)
      );
    } else {
      if (b.cap) text(g, b.cap, 0, 0, b.em * 0.63, true, soft);
      if (b.prefix) text(g, b.prefix, 0, 0, b.em, false, soft);
      if (b.placeholder) {
        const y = b.dy + b.em;
        el(g, "line", {
          x1: b.lead,
          y1: y,
          x2: b.lead + b.tw,
          y2: y,
          stroke: soft,
          "stroke-width": 0.12
        });
      }
      text(
        g,
        b.placeholder || b.text,
        b.lead,
        b.dy,
        b.em,
        p.bold,
        b.placeholder ? outputColor("#8491a8", mode === "mono" ? "gray" : mode) : ink,
        b.placeholder ? "ui value" : "value"
      ).setAttribute("font-style", p.italic ? "italic" : "normal");
    }
    const pad = Math.min(0.48, 3 / px);
    el(g, "rect", {
      class: "ui frame",
      x: -pad,
      y: -pad,
      rx: pad * 0.9,
      width: b.w + 2 * pad,
      height: b.h + 2 * pad
    });
  }
  const selection = boxes[items.findIndex((p) => p.id === active)];
  if (selection && !editing) {
    const pad = Math.min(0.48, 3 / px);
    const handle = el(svg, "circle", {
      "data-handle": "size",
      class: "ui",
      cx: selection.x + selection.w + pad,
      cy: selection.y + selection.h + pad,
      r: 5.7 / px
    });
    el(handle, "title", {}, t("size"));
  }
  return { svg, issue, dense, lightQr, coveredQr };
}
