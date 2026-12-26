import type Database from "./sqlite-driver";

export function queryInChunks<TRow>(
  db: Database.Database,
  items: readonly string[],
  sql: (placeholders: string) => string,
  chunkSize: 400 | 500 = 500
): TRow[] {
  const rows: TRow[] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    const chunk = items.slice(index, index + chunkSize);
    const placeholders = chunk.map(() => "?").join(", ");
    rows.push(...(db.prepare(sql(placeholders)).all(...chunk) as TRow[]));
  }
  return rows;
}
