import type { StatisticsQuery } from "../../../shared/types";

/** Fill quiet periods so equally spaced points really represent equal calendar intervals. */
export function statisticsCalendar(query: StatisticsQuery | undefined, recorded: string[]): string[] {
  if (!query?.fromDate || !query.toDate || !recorded.length) return recorded;
  const start = new Date(query.fromDate + "T00:00:00Z");
  const end = new Date(query.toDate + "T00:00:00Z");
  if (query.granularity === "month") {
    start.setUTCDate(1);
    end.setUTCDate(1);
  }
  const keys: string[] = [];
  while (start <= end && keys.length <= 600) {
    keys.push(start.toISOString().slice(0, query.granularity === "month" ? 7 : 10));
    if (query.granularity === "month") start.setUTCMonth(start.getUTCMonth() + 1);
    else start.setUTCDate(start.getUTCDate() + 1);
  }
  return keys.length <= 600 ? keys : recorded;
}
