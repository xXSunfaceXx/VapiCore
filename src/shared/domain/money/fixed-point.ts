export const MONEY_MICROS_PER_UNIT = 1_000_000;

const isMissingNumericValue = (value: unknown) =>
  value === null || value === undefined || typeof value === "boolean" || (typeof value === "string" && !value.trim());

export const toMoneyMicros = (amountRaw: unknown): number | null => {
  if (isMissingNumericValue(amountRaw)) return null;
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const micros = Math.round(amount * MONEY_MICROS_PER_UNIT);
  return Number.isSafeInteger(micros) ? micros : null;
};

export const multiplyMoneyMicros = (unitCostMicrosRaw: unknown, quantityRaw: unknown): number | null => {
  if (isMissingNumericValue(unitCostMicrosRaw) || isMissingNumericValue(quantityRaw)) return null;
  const unitCostMicros = Number(unitCostMicrosRaw);
  const quantity = Number(quantityRaw);
  if (!Number.isSafeInteger(unitCostMicros) || unitCostMicros < 0) return null;
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  const totalMicros = Math.round(unitCostMicros * quantity);
  return Number.isSafeInteger(totalMicros) ? totalMicros : null;
};

export const fromMoneyMicros = (microsRaw: unknown): number | null => {
  if (isMissingNumericValue(microsRaw)) return null;
  const micros = Number(microsRaw);
  if (!Number.isSafeInteger(micros)) return null;
  return micros / MONEY_MICROS_PER_UNIT;
};
