import { createMemo, createSignal, onCleanup, onMount, type Accessor } from "solid-js";
import {
  resolveUiThemePalette,
  type UiThemePreference,
  type UiThemePaletteDefinition
} from "../shared/ui-theme";

const mix = (first: string, second: string, weight: number) =>
  "#" +
  [1, 3, 5]
    .map((offset) =>
      Math.round(
        parseInt(first.slice(offset, offset + 2), 16) * weight +
          parseInt(second.slice(offset, offset + 2), 16) * (1 - weight)
      )
        .toString(16)
        .padStart(2, "0")
    )
    .join("");

/** Adapt the original palettes to the shared renderer's surface tokens. */
export function themeVariables(palette: UiThemePaletteDefinition): Record<string, string> {
  if (palette.id === "dark" || palette.id === "light") return {};
  const tokens = palette.tokens;
  const panel = tokens["--card"];
  const text = tokens["--text"];
  const accent = tokens["--accent"];
  const hover = mix(accent, panel, 0.12);
  const dark = palette.mode === "dark";
  return {
    "--background": tokens["--bg"],
    "--sidebar": mix(tokens["--bg"], panel, 0.8),
    "--panel": panel,
    "--input": mix(text, panel, 0.05),
    "--text": text,
    "--muted": mix(text, panel, 0.77),
    "--line": mix(text, panel, 0.25),
    "--table-line": mix(text, panel, 0.16),
    "--button": mix(text, panel, 0.07),
    "--hover": hover,
    "--menu-hover": dark ? mix(text, hover, 0.11) : hover,
    "--stripe": tokens["--table-stripe"],
    "--selected": mix(accent, panel, 0.2),
    "--focus": text,
    "--field-focus": accent,
    "--danger": tokens["--danger"],
    "--nav-button": mix(text, panel, 0.07)
  };
}

export function createTheme(preference: Accessor<UiThemePreference>) {
  const query = window.matchMedia?.("(prefers-color-scheme: dark)");
  const [dark, setDark] = createSignal(query?.matches ?? true);
  const changed = () => setDark(query?.matches ?? true);
  onMount(() => query?.addEventListener("change", changed));
  onCleanup(() => query?.removeEventListener("change", changed));
  const palette = createMemo(() => resolveUiThemePalette(preference(), dark()));
  const style = createMemo(() => themeVariables(palette()));
  return { palette, mode: () => palette().mode, style };
}
