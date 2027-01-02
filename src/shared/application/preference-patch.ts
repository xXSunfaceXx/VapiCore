/** Apply only fields explicitly changed in this window; arrays are single choices. */
export function mergePreferenceChanges(before: unknown, after: unknown, current: unknown): unknown {
  if (JSON.stringify(before) === JSON.stringify(after)) return current;
  const object = (value: unknown): value is Record<string, unknown> =>
    Boolean(value && typeof value === "object" && !Array.isArray(value));
  if ((object(before) || before === undefined) && object(after) && object(current)) {
    const previous = before ?? {};
    // Keep the new key order. The last width identifies the column adjusted
    // most recently, even when a different window has added other columns.
    const otherKeys = Object.keys(current).filter((key) => !Object.hasOwn(after, key));
    return Object.fromEntries(
      [...otherKeys, ...Object.keys(after)]
        .map((key) => [key, mergePreferenceChanges(previous[key], after[key], current[key])])
        .filter(([, value]) => value !== undefined)
    );
  }
  return after;
}
