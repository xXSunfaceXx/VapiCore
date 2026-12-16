/** Apply only fields explicitly changed in this window; arrays are single choices. */
export function mergePreferenceChanges(before: unknown, after: unknown, current: unknown): unknown {
  if (JSON.stringify(before) === JSON.stringify(after)) return current;
  const object = (value: unknown): value is Record<string, unknown> =>
    Boolean(value && typeof value === "object" && !Array.isArray(value));
  if ((object(before) || before === undefined) && object(after) && object(current)) {
    const previous = before ?? {};
    return Object.fromEntries(
      [...new Set([...Object.keys(previous), ...Object.keys(after), ...Object.keys(current)])]
        .map((key) => [key, mergePreferenceChanges(previous[key], after[key], current[key])])
        .filter(([, value]) => value !== undefined)
    );
  }
  return after;
}
