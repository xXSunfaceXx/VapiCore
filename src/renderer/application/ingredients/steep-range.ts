export type IngredientSteepRange = {
  steepDays: number | null;
  steepDaysMax: number | null;
};

const normalizeWholeDays = (valueRaw: unknown) => {
  if (valueRaw === null || valueRaw === undefined) return null;
  if (typeof valueRaw === "string" && valueRaw.trim().length === 0) return null;
  const value = Number(valueRaw);
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.trunc(value));
};

export const normalizeIngredientSteepRange = (fromRaw: unknown, toRaw: unknown): IngredientSteepRange => {
  const fromDays = normalizeWholeDays(fromRaw);
  const toDays = normalizeWholeDays(toRaw);
  if (fromDays === null && toDays === null) {
    return { steepDays: null, steepDaysMax: null };
  }
  if (fromDays === null) {
    return { steepDays: toDays, steepDaysMax: null };
  }
  if (toDays === null || toDays === fromDays) {
    return { steepDays: fromDays, steepDaysMax: null };
  }
  return {
    steepDays: Math.min(fromDays, toDays),
    steepDaysMax: Math.max(fromDays, toDays)
  };
};
