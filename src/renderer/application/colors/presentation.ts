import type { FunctionColors, TypeColorKey } from "../../../shared/application/function-colors-contract";
import { typeColorKeys } from "../../../shared/application/function-colors-contract";
import { liquidSteepStatus } from "../../../shared/application/row-signals";
import type { ColorText } from "./text";

export function colorWithAlpha(hex: string, alpha: number) {
  if (alpha <= 0.001) return "transparent";
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${Math.round(alpha * 1000) / 1000})`;
}
export const typeColorStyle = (kind: TypeColorKey) => ({ color: `var(--ingredient-type-${kind})` });
export const functionColorVariables = (colors: FunctionColors) =>
  Object.fromEntries([
    ...typeColorKeys.map((kind) => [`--ingredient-type-${kind}`, colors.typeColors[kind]]),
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
