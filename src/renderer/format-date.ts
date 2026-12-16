import { europeanDateLocale } from "../shared/language";
import { isStatisticsDate } from "../shared/statistics-date-range";

const formatters = new Map<string, Intl.DateTimeFormat>();
export function formatDate(value: string | null | undefined, language: string, includeTime = false) {
  if (!value) return "—";
  const calendarDay = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (calendarDay && !isStatisticsDate(value)) return "—";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "—";
  const locale = europeanDateLocale(language);
  const showTime = includeTime && !calendarDay;
  const key = `${locale}:${calendarDay}:${showTime}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      ...(calendarDay ? { timeZone: "UTC" } : {}),
      ...(showTime ? ({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const) : {})
    });
    formatters.set(key, formatter);
  }
  return formatter.format(timestamp);
}
