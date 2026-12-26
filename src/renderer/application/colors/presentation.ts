import {
  typeColorKeys,
  type FunctionColors,
  type StatisticsColorKey,
  type TypeColorKey
} from "../../../shared/application/function-colors-contract";
import type { ResolvedUiTheme } from "../../../shared/ui-theme";
import { liquidSteepStatus } from "../../../shared/application/row-signals";
import type { ColorText } from "./text";

export function colorWithAlpha(hex: string, alpha: number) {
  if (alpha <= 0.001) return "transparent";
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${Math.round(alpha * 1000) / 1000})`;
}
export const typeColorStyle = (kind: TypeColorKey) => ({ color: `var(--ingredient-type-${kind})` });
const statisticsDefaults = {
  dark: {
    total: "#E5D16A",
    flavor: "#FF91BF",
    nicotine: "#A3DDDD",
    pg: "#8AC3FF",
    vg: "#85D7A6",
    vpg: "#C7A6FF",
    premix: "#FFB18F"
  },
  light: {
    total: "#786400",
    flavor: "#A7295D",
    nicotine: "#15656A",
    pg: "#175D9E",
    vg: "#246B41",
    vpg: "#6E3DAF",
    premix: "#A14825"
  }
};

// Keep the original premix palette order. Only explicitly chosen colors override theme defaults.
export function statisticsPalette(
  colors: FunctionColors,
  mode: ResolvedUiTheme
): Record<StatisticsColorKey, string> {
  const base = statisticsDefaults[mode];
  return {
    ...base,
    mixingCost: base.vg,
    purchases: base.pg,
    ingredientHistory: base.flavor,
    line1: base.flavor,
    line2: base.pg,
    line3: base.vg,
    line4: base.total,
    line5: base.vpg,
    line6: base.premix,
    line7: base.nicotine,
    ...colors.statisticsColors
  };
}
export const functionColorVariables = (colors: FunctionColors, mode: ResolvedUiTheme) =>
  Object.fromEntries([
    ...typeColorKeys.map((kind) => [`--ingredient-type-${kind}`, colors.typeColors[kind]]),
    ...Object.entries(statisticsPalette(colors, mode)).map(([key, color]) => [`--stats-${key}`, color]),
    ["--stats-accent", statisticsDefaults[mode].pg],
    ["--steep-fresh", colorWithAlpha(colors.steepColorFresh, colors.steepAlphaFresh)],
    ["--steep-half", colorWithAlpha(colors.steepColorHalf, colors.steepAlphaHalf)],
    ["--steep-done", colorWithAlpha(colors.steepColorDone, colors.steepAlphaDone)],
    ["--stock-alarm", colorWithAlpha(colors.stockAlarmColor, colors.stockAlarmAlpha)],
    [
      "--shopping-owned",
      colorWithAlpha(
        colors.shoppingOwnedHighlightColor,
        colors.shoppingOwnedHighlightEnabled ? colors.shoppingOwnedHighlightAlpha : 0
      )
    ]
  ]);
export function steepLabel(status: ReturnType<typeof liquidSteepStatus>, text: ColorText) {
  if (!status) return null;
  if (status.stage === "done") return text("ui.recipe.readyNowLabel");
  return status.showHours
    ? text(status.remainingHours === 1 ? "ui.recipe.hourSingular" : "ui.recipe.hourPlural", {
        hours: status.remainingHours
      })
    : text(status.remainingDays === 1 ? "ui.recipe.daySingular" : "ui.recipe.dayPlural", {
        days: status.remainingDays
      });
}
