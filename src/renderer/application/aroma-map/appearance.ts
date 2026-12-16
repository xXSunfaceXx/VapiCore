import blueIcon from "./icons/02-dunkelblau.svg?raw";
import cyanIcon from "./icons/01-hellblau.svg?raw";
import greenIcon from "./icons/08-gruen.svg?raw";
import violetIcon from "./icons/07-violett.svg?raw";
import pinkIcon from "./icons/06-rosa.svg?raw";
import yellowIcon from "./icons/03-gelb.svg?raw";
import orangeIcon from "./icons/04-orange.svg?raw";
import coralIcon from "./icons/05-koralle.svg?raw";
import type { AromaMapNode } from "../../../shared/application/aroma-map-contract";

// Supplied colors follow connectivity from small/cool to large/warm.
const palette = [
  { svg: blueIcon, color: "#4b78dc" },
  { svg: cyanIcon, color: "#62c6f4" },
  { svg: greenIcon, color: "#62bb8c" },
  { svg: violetIcon, color: "#9c83dc" },
  { svg: pinkIcon, color: "#d477b4" },
  { svg: yellowIcon, color: "#e5c447" },
  { svg: orangeIcon, color: "#ec9b55" },
  { svg: coralIcon, color: "#e57c79" }
] as const;
const glassOpacities = [0.2, 0.24, 0.28, 0.32, 0.36, 0.4, 0.44, 0.48] as const;
const frequencyBand = (connections: number, reference: number) =>
  Math.min(
    palette.length - 1,
    Math.floor(Math.sqrt(Math.max(0, connections) / Math.max(1, reference, connections)) * palette.length)
  );
export function nodeColor(connections: number, reference: number) {
  return palette[frequencyBand(connections, reference)]!.color;
}

// The authored circle has a 464px diameter inside its 512px SVG canvas.
// Match the graph boundary to the circle, not the transparent image margin.
export const GLASS_IMAGE_SCALE = 512 / 464;

export function nodeAppearance(node: AromaMapNode, connections: number, reference: number) {
  const band = frequencyBand(connections, reference);
  const { svg: original, color } = palette[band]!;
  const glassOpacity = glassOpacities[band]!;
  const scale = glassOpacity / 0.16;
  const foreground = "#f2f5fa";
  // Adjust only the authored glass fill. Colors, outlines, highlights, the
  // central droplet and text retain their original appearance.
  const svg = original
    .replace(
      /<linearGradient\b[^>]*id="[^"]*-linear-gradient-1"[^>]*>[\s\S]*?<\/linearGradient>/u,
      (gradient) =>
        gradient.replace(
          /stop-opacity="([\d.]+)"/gu,
          (_, value: string) =>
            `stop-opacity="${Number(Math.min(glassOpacity, Number(value) * scale).toFixed(4))}"`
        )
    )
    .replace(
      "</svg>",
      `<text x="256" y="136" text-anchor="middle" font-family="Arial,sans-serif" font-size="42" font-weight="600" fill="${foreground}">${Math.max(0, Math.trunc(node.recipes))}</text></svg>`
    );
  return {
    color,
    foreground,
    glassOpacity,
    image: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  };
}

export function badgeMetrics(projectedDiameter: number, zoom: number, selected = false) {
  const scale = Math.max(0.08, zoom);
  const diameter = Math.max(projectedDiameter, (selected ? 88 : 36) / scale);
  return {
    diameter,
    fontSize: Math.max(12 / scale, diameter * 0.09),
    labelVisible: diameter * scale >= 68
  };
}

export const nodeDisplayName = (node: Pick<AromaMapNode, "name" | "manufacturer">) =>
  [node.manufacturer.trim(), node.name.trim()].filter(Boolean).join(" · ");

export function badgeLabel(
  name: string,
  width: number,
  measure: (text: string) => number = (text) => Array.from(text).length
) {
  const limit = Math.max(1, width);
  const shorten = (text: string, appendEllipsis = false) => {
    if (!appendEllipsis && measure(text) <= limit) return text;
    const chars = Array.from(text);
    let low = 0,
      high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (measure(chars.slice(0, mid).join("") + "…") <= limit) low = mid;
      else high = mid - 1;
    }
    return chars.slice(0, low).join("") + "…";
  };
  const lines: string[] = [];
  let line = "";
  for (const part of name.replace(/\s+/gu, " ").trim().split(" ")) {
    const word = shorten(part);
    if (line && measure(line + " " + word) > limit) {
      lines.push(line);
      line = word;
    } else line += (line ? " " : "") + word;
  }
  if (line) lines.push(line);
  return lines.length <= 2 ? lines.join("\n") : lines[0] + "\n" + shorten(lines[1]!, true);
}
