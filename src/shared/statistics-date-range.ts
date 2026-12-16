import { europeanDateLocale } from "./language";
import type { StatisticsGranularity } from "./types";

const DAY_MS = 86_400_000;

export const statisticsLocalDate = (now = Date.now()): string => {
  const date = new Date(now);
  return [
    date.getFullYear().toString().padStart(4, "0"),
    (date.getMonth() + 1).toString().padStart(2, "0"),
    date.getDate().toString().padStart(2, "0")
  ].join("-");
};

export const statisticsDayBoundary = (date: string, end = false): string =>
  new Date(`${date}T${end ? "23:59:59.999" : "00:00:00.000"}`).toISOString();

export const statisticsCalendarKey = (): string =>
  `${statisticsLocalDate()}|${Intl.DateTimeFormat().resolvedOptions().timeZone}|${new Date().getTimezoneOffset()}`;

export const isStatisticsDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
};

export const isStatisticsDateRangeValid = (fromDate: string | null, toDate: string | null): boolean =>
  (fromDate === null || isStatisticsDate(fromDate)) &&
  (toDate === null || isStatisticsDate(toDate)) &&
  (fromDate === null || toDate === null || fromDate <= toDate);

export const statisticsGranularity = (
  fromDate: string | null,
  toDate: string | null,
  nowMs: number
): StatisticsGranularity => {
  const end = toDate ? Date.parse(`${toDate}T23:59:59.999Z`) : nowMs;
  const start = fromDate ? Date.parse(`${fromDate}T00:00:00.000Z`) : end - 365 * DAY_MS;
  return end - start <= 120 * DAY_MS ? "day" : "month";
};

export const statisticsBucketLabel = (key: string, granularity: StatisticsGranularity, locale: string) => {
  const date = granularity === "month" ? `${key}-01` : key;
  if (!isStatisticsDate(date)) return key;
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString(europeanDateLocale(locale), {
    timeZone: "UTC",
    year: "numeric",
    ...(granularity === "month" ? { month: "short" } : { day: "2-digit", month: "2-digit" })
  });
};
