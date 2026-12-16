import { translate } from "../../translations/runtime";
import originals from "./texts.json";
import type { Language } from "../../labels";
export type StatisticsTextKey = keyof typeof originals.de;
export const statisticsText =
  (language: Language) =>
  (key: StatisticsTextKey, values: Record<string, string> = {}) =>
    translate(originals, "statistics", language, key, values);

export type StatisticsText = ReturnType<typeof statisticsText>;
