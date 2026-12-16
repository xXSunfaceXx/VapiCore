import type { CurrencyCode } from "../shared/currency";
import type { Language } from "./labels";
import type { MassRounding, MassUnit } from "../shared/application/workspace-contract";
import { DEFAULT_MASS_ROUNDING, DEFAULT_MASS_UNIT } from "../shared/constants";

const formatters = new Map<string, Intl.NumberFormat>();
const maximumCachedFormatters = 32;
function formatter(language: Language, options: Intl.NumberFormatOptions) {
  const key = JSON.stringify([language, options]);
  const existing = formatters.get(key);
  if (existing) return existing;
  const created = new Intl.NumberFormat(language, options);
  if (formatters.size >= maximumCachedFormatters) formatters.delete(formatters.keys().next().value!);
  formatters.set(key, created);
  return created;
}

export const formatDecimal = (
  value: number,
  language: Language,
  maximumFractionDigits = 3,
  minimumFractionDigits = 0
) => formatter(language, { maximumFractionDigits, minimumFractionDigits }).format(value);

export const formatCalculation = (value: number, language: Language) => {
  const rounded = Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
  return formatDecimal(rounded === 0 ? 0 : value, language, 2, Number.isInteger(rounded) ? 0 : 2);
};

export const massValue = (grams: number, unit: MassUnit = DEFAULT_MASS_UNIT) =>
  unit === "mg" ? grams * 1000 : grams;

// Suppress binary floating-point tails before directed decimal rounding, including g/mg conversion.
const displayQuantity = (value: number) => Number(value.toPrecision(15));
const formatRoundedQuantity = (
  value: number,
  language: Language,
  rounding: Exclude<MassRounding, "exact">,
  unit: MassUnit | "ml"
) => {
  // Quantize whole tenths first: Intl's fractional roundingIncrement can round an exact
  // boundary such as 42.2 upward again because of its binary representation.
  const steps = displayQuantity(unit === "mg" ? value / 100 : value * 10);
  const roundedSteps = rounding === "up" ? Math.ceil(steps) : Math.floor(steps);
  const rounded = unit === "mg" ? roundedSteps * 100 : roundedSteps / 10;
  return formatter(language, {
    minimumFractionDigits: unit === "mg" ? 0 : 2,
    maximumFractionDigits: unit === "mg" ? 0 : 2,
    // 0.1 g = 100 mg. Keep two displayed decimals for fractional g/ml, e.g. 43.90.
    trailingZeroDisplay: "stripIfInteger",
    signDisplay: "negative"
  }).format(rounded);
};

export const formatMass = (
  grams: number,
  language: Language,
  unit: MassUnit = DEFAULT_MASS_UNIT,
  rounding: MassRounding = DEFAULT_MASS_ROUNDING
) => {
  const value = massValue(grams, unit);
  return rounding === "exact"
    ? formatter(language, { maximumFractionDigits: unit === "mg" ? 0 : 3, signDisplay: "negative" }).format(
        displayQuantity(value)
      )
    : formatRoundedQuantity(value, language, rounding, unit);
};

export const formatVolume = (
  milliliters: number,
  language: Language,
  rounding: MassRounding = DEFAULT_MASS_ROUNDING
) =>
  rounding === "exact"
    ? formatCalculation(milliliters, language)
    : formatRoundedQuantity(milliliters, language, rounding, "ml");

export const formatMoney = (value: number, language: Language, currency: CurrencyCode) =>
  formatter(language, { style: "currency", currency }).format(value);
