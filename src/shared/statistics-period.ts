import type { StatisticsSelection } from "./application/statistics-contract";
import { statisticsLocalDate } from "./statistics-date-range";
export type StatisticsPeriodPreset = "all" | "month" | "30days" | "year" | "custom";
const day = 86_400_000;
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export function statisticsPeriod(preset: "month" | "30days" | "year", now = Date.now()): StatisticsSelection {
  const today = statisticsLocalDate(now);
  return {
    fromDate:
      preset === "month"
        ? today.slice(0, 7) + "-01"
        : preset === "year"
          ? today.slice(0, 4) + "-01-01"
          : date(Date.parse(today + "T00:00:00Z") - 29 * day),
    toDate: today
  };
}
