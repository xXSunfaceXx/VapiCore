import { z } from "zod";

export const typeColorKeys = ["Nicotine", "Flavor", "PG", "VG", "Other"] as const;
export type TypeColorKey = (typeof typeColorKeys)[number];
export const statisticsSeriesKeys = [
  "flavor",
  "nicotine",
  "pg",
  "vg",
  "vpg",
  "premix",
  "mixingCost",
  "purchases",
  "ingredientHistory",
  "total"
] as const;
export const premixLineKeys = ["line1", "line2", "line3", "line4", "line5", "line6", "line7"] as const;
const statisticsColorKeys = [...statisticsSeriesKeys, ...premixLineKeys] as const;
export type StatisticsColorKey = (typeof statisticsColorKeys)[number];
export const normalizeHexColor = (value: string) => {
  const upper = value.trim().toUpperCase();
  return upper.length === 4 ? `#${upper[1]}${upper[1]}${upper[2]}${upper[2]}${upper[3]}${upper[3]}` : upper;
};
const hexColor = z
  .string()
  .trim()
  .regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i)
  .transform(normalizeHexColor);
const opacity = z
  .number()
  .finite()
  .min(0)
  .max(1)
  .transform((value) => Math.round(value * 1000) / 1000);
export const functionColorsSchema = z
  .object({
    typeColors: z
      .object({ Nicotine: hexColor, Flavor: hexColor, PG: hexColor, VG: hexColor, Other: hexColor })
      .strict(),
    statisticsColors: z.partialRecord(z.enum(statisticsColorKeys), hexColor).optional(),
    steepColorFresh: hexColor,
    steepColorHalf: hexColor,
    steepColorDone: hexColor,
    steepAlphaFresh: opacity,
    steepAlphaHalf: opacity,
    steepAlphaDone: opacity,
    steepDoneHideDays: z.number().int().min(0).max(3650),
    stockAlarmEnabled: z.boolean(),
    stockAlarmColor: hexColor,
    stockAlarmAlpha: opacity,
    shoppingOwnedHighlightEnabled: z.boolean(),
    shoppingOwnedHighlightColor: hexColor,
    shoppingOwnedHighlightAlpha: opacity
  })
  .strict();
export type FunctionColors = z.infer<typeof functionColorsSchema>;
export const DEFAULT_FUNCTION_COLORS: FunctionColors = Object.freeze({
  typeColors: Object.freeze({
    Nicotine: "#D7B44A",
    Flavor: "#F472B6",
    PG: "#60A5FA",
    VG: "#60A5FA",
    Other: "#1D4ED8"
  }),
  steepColorFresh: "#EF4444",
  steepColorHalf: "#F59E0B",
  steepColorDone: "#22C55E",
  steepAlphaFresh: 0.24,
  steepAlphaHalf: 0.24,
  steepAlphaDone: 0.24,
  steepDoneHideDays: 0,
  stockAlarmEnabled: true,
  stockAlarmColor: "#EF4444",
  stockAlarmAlpha: 0.24,
  shoppingOwnedHighlightEnabled: true,
  shoppingOwnedHighlightColor: "#22C55E",
  shoppingOwnedHighlightAlpha: 0.24
});
const record = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
const bounded = (raw: unknown, fallback: number, maximum: number, integer = false) => {
  const parsed =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim()
        ? Number(raw.replace(",", "."))
        : NaN;
  return Number.isFinite(parsed)
    ? Math.min(maximum, Math.max(0, integer ? Math.trunc(parsed) : Math.round(parsed * 1000) / 1000))
    : fallback;
};
export function normalizeStoredFunctionColors(raw: unknown): FunctionColors {
  const input = record(raw);
  const types = record(input.typeColors);
  const defaults = DEFAULT_FUNCTION_COLORS;
  const result: FunctionColors = { ...defaults, typeColors: { ...defaults.typeColors } };
  for (const key of typeColorKeys)
    result.typeColors[key] = hexColor.safeParse(types[key]).data ?? defaults.typeColors[key];
  if (input.statisticsColors !== undefined) {
    const stored = record(input.statisticsColors);
    for (const key of statisticsColorKeys) {
      const value = hexColor.safeParse(stored[key]).data;
      if (value) (result.statisticsColors ??= {})[key] = value;
    }
  }
  for (const key of [
    "steepColorFresh",
    "steepColorHalf",
    "steepColorDone",
    "stockAlarmColor",
    "shoppingOwnedHighlightColor"
  ] as const)
    result[key] = hexColor.safeParse(input[key]).data ?? defaults[key];
  for (const key of [
    "steepAlphaFresh",
    "steepAlphaHalf",
    "steepAlphaDone",
    "stockAlarmAlpha",
    "shoppingOwnedHighlightAlpha"
  ] as const)
    result[key] = bounded(input[key], defaults[key], 1);
  result.steepDoneHideDays = bounded(input.steepDoneHideDays, 0, 3650, true);
  for (const key of ["stockAlarmEnabled", "shoppingOwnedHighlightEnabled"] as const)
    if (typeof input[key] === "boolean") result[key] = input[key];
  return result;
}
export const functionColors = (preferences: { functionColors?: FunctionColors }) =>
  preferences.functionColors ?? DEFAULT_FUNCTION_COLORS;
