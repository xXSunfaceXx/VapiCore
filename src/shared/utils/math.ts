export const clamp = (value: number, min = 0, max = Number.POSITIVE_INFINITY) =>
  Math.min(max, Math.max(min, value));

export const roundTo = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

export const toFiniteNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export const densityFromCarrier = (pgPct: number, vgPct: number, pgDensity: number, vgDensity: number) =>
  (pgPct / 100) * pgDensity + (vgPct / 100) * vgDensity;
