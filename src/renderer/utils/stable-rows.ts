/** Reuse unchanged IPC rows so refreshes retain their DOM, focus and scroll anchors. */
export function stableRows<Row>(previous: Row[], next: Row[], key: (row: Row) => string): Row[] {
  const known = new Map(previous.map((row) => [key(row), row]));
  const result = next.map((row) => {
    const old = known.get(key(row));
    return old !== undefined && JSON.stringify(old) === JSON.stringify(row) ? old : row;
  });
  return result.length === previous.length && result.every((row, index) => row === previous[index])
    ? previous
    : result;
}
