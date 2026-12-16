export const actionTargetIds = (
  rows: readonly { id: string }[],
  selected: ReadonlySet<string>,
  targetId?: string
) => {
  const ids = rows.filter((row) => selected.has(row.id)).map((row) => row.id);
  return ids.length > 1 && (!targetId || selected.has(targetId)) ? ids : targetId ? [targetId] : [];
};
export const retainSelection = (rows: readonly { id: string }[], selected: Set<string>) => {
  const available = new Set(rows.map((row) => row.id));
  const next = new Set([...selected].filter((id) => available.has(id)));
  return next.size === selected.size ? selected : next;
};
