import { clamp, roundTo } from "../../../shared/utils/math";
import {
  ATF_MAX_CHART_TICKS,
  ATF_MAX_PERCENT,
  ATF_MAX_SERIES_POINTS
} from "../../../shared/contracts/atf-stats";

export type AtfUsagePoint = { percent: number; recipes: number };
export type AtfChartPoint = AtfUsagePoint & { x: number; y: number };

type AtfYTick = {
  value: number;
  y: number;
  label: string;
};

type AtfXTick = {
  value: number;
  x: number;
  label: string;
};

export type AtfChartData = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  yTicks: AtfYTick[];
  xTicks: AtfXTick[];
  xMinorTicks: { value: number; x: number }[];
  totalPath: string;
  publicPath: string;
  privatePath: string;
  totalPoints: AtfChartPoint[];
  publicPoints: AtfChartPoint[];
  privatePoints: AtfChartPoint[];
};

export const sortUsageSeries = (series: AtfUsagePoint[]) => {
  if (
    series.length > ATF_MAX_SERIES_POINTS ||
    series.some(
      (point) =>
        !point ||
        !Number.isFinite(point.percent) ||
        point.percent < 0 ||
        point.percent > ATF_MAX_PERCENT ||
        !Number.isSafeInteger(point.recipes) ||
        point.recipes < 0
    )
  )
    return [];
  return series.slice().sort((left, right) => left.percent - right.percent);
};

export const sumUsageSeries = (series: AtfUsagePoint[]) =>
  series.reduce(
    (sum, point) =>
      Math.min(Number.MAX_SAFE_INTEGER, sum + Math.max(0, Math.trunc(Number(point.recipes) || 0))),
    0
  );

export const usageChartRange = (series: AtfUsagePoint[][], recommendedMaximum: number) => {
  const points = series.flatMap(sortUsageSeries);
  const maximum = points.length
    ? Math.max(0.1, ...points.map((point) => Math.ceil(point.percent * 10) / 10))
    : 10;
  const recommended =
    Number.isFinite(recommendedMaximum) && recommendedMaximum > 0
      ? Math.min(maximum, Math.max(0.1, Math.ceil(recommendedMaximum * 10) / 10))
      : maximum;
  const initial = points.some((point) => point.recipes > 0 && point.percent <= recommended)
    ? recommended
    : maximum;
  return { maximum, initial };
};

export const filterUsageByLimit = (series: AtfUsagePoint[], limit: number) => {
  const next = sortUsageSeries(series).filter((point) => point.percent <= limit);
  if (next.length > 0 && next[0]!.percent > 0) {
    next.unshift({ percent: 0, recipes: 0 });
  }
  return next;
};

const niceTickStep = (raw: number) => {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow10 = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / pow10;
  if (scaled <= 1) return pow10;
  if (scaled <= 2) return 2 * pow10;
  if (scaled <= 5) return 5 * pow10;
  return 10 * pow10;
};

export const smoothSvgPath = (points: AtfChartPoint[]) => {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${points[0]!.x.toFixed(2)} ${points[0]!.y.toFixed(2)}`;
  if (points.length === 2) {
    return `M${points[0]!.x.toFixed(2)} ${points[0]!.y.toFixed(2)} L${points[1]!.x.toFixed(2)} ${points[1]!.y.toFixed(2)}`;
  }

  const intervals = points.slice(0, -1).map((point, index) => points[index + 1]!.x - point.x);
  if (intervals.some((interval) => !Number.isFinite(interval) || interval <= 0)) {
    return points
      .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
      .join(" ");
  }

  const slopes = intervals.map((interval, index) => (points[index + 1]!.y - points[index]!.y) / interval);
  const tangents = new Array<number>(points.length).fill(0);
  const endpointTangent = (
    interval: number,
    adjacentInterval: number,
    slope: number,
    adjacentSlope: number
  ) => {
    const tangent =
      ((2 * interval + adjacentInterval) * slope - interval * adjacentSlope) / (interval + adjacentInterval);
    if (Math.sign(tangent) !== Math.sign(slope)) return 0;
    if (Math.sign(slope) !== Math.sign(adjacentSlope) && Math.abs(tangent) > Math.abs(3 * slope)) {
      return 3 * slope;
    }
    return tangent;
  };

  tangents[0] = endpointTangent(intervals[0]!, intervals[1]!, slopes[0]!, slopes[1]!);
  tangents[tangents.length - 1] = endpointTangent(
    intervals[intervals.length - 1]!,
    intervals[intervals.length - 2]!,
    slopes[slopes.length - 1]!,
    slopes[slopes.length - 2]!
  );
  for (let index = 1; index < points.length - 1; index += 1) {
    const previousSlope = slopes[index - 1]!;
    const nextSlope = slopes[index]!;
    if (previousSlope === 0 || nextSlope === 0 || Math.sign(previousSlope) !== Math.sign(nextSlope)) {
      tangents[index] = 0;
      continue;
    }
    const previousInterval = intervals[index - 1]!;
    const nextInterval = intervals[index]!;
    const previousWeight = 2 * nextInterval + previousInterval;
    const nextWeight = nextInterval + 2 * previousInterval;
    tangents[index] =
      (previousWeight + nextWeight) / (previousWeight / previousSlope + nextWeight / nextSlope);
  }

  let path = `M${points[0]!.x.toFixed(2)} ${points[0]!.y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!;
    const end = points[index + 1]!;
    const interval = intervals[index]!;
    const cp1x = start.x + interval / 3;
    const cp1y = start.y + (tangents[index]! * interval) / 3;
    const cp2x = end.x - interval / 3;
    const cp2y = end.y - (tangents[index + 1]! * interval) / 3;
    path += ` C${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }
  return path;
};

type BuildAtfChartDataOptions = {
  limit: number;
  baseWidth: number;
  baseHeight: number;
  language?: string;
  seriesTotal: AtfUsagePoint[];
  seriesPublic: AtfUsagePoint[];
  seriesPrivate: AtfUsagePoint[];
};

export const buildAtfChartData = (opts: BuildAtfChartDataOptions): AtfChartData => {
  const width = clamp(Math.round(Number.isFinite(opts.baseWidth) ? opts.baseWidth : 300), 200, 2200);
  const height = clamp(Math.round(Number.isFinite(opts.baseHeight) ? opts.baseHeight : 250), 220, 1200);
  const left = 46;
  const right = 14;
  const top = 12;
  const bottom = 30;
  const plotW = Math.max(1, width - left - right);
  const plotH = Math.max(1, height - top - bottom);
  const xMax = Number.isFinite(opts.limit) ? clamp(opts.limit, 0.1, ATF_MAX_PERCENT) : 0.1;
  const totalSeries = filterUsageByLimit(opts.seriesTotal, xMax);
  const publicSeries = filterUsageByLimit(opts.seriesPublic, xMax);
  const privateSeries = filterUsageByLimit(opts.seriesPrivate, xMax);
  const yPeak = Math.max(
    1,
    ...totalSeries.map((point) => point.recipes),
    ...publicSeries.map((point) => point.recipes),
    ...privateSeries.map((point) => point.recipes)
  );
  const yIntervals = Math.max(2, Math.min(ATF_MAX_CHART_TICKS - 1, Math.floor(plotH / 24)));
  const yStep = Math.max(1, niceTickStep(yPeak / yIntervals));
  const yMax = Math.max(yStep, Math.ceil(yPeak / yStep) * yStep);
  const toChartPoints = (series: AtfUsagePoint[]): AtfChartPoint[] =>
    series.map((point) => {
      const x = left + (point.percent / xMax) * plotW;
      const y = top + (1 - point.recipes / yMax) * plotH;
      return { ...point, x, y };
    });
  const totalPoints = toChartPoints(totalSeries);
  const publicPoints = toChartPoints(publicSeries);
  const privatePoints = toChartPoints(privateSeries);
  const yTicks: AtfYTick[] = [];
  for (let index = 0; index < ATF_MAX_CHART_TICKS && index * yStep <= yMax + 0.0001; index += 1) {
    const value = index * yStep;
    const y = top + (1 - value / yMax) * plotH;
    const compact = new Intl.NumberFormat(opts.language ?? "de", {
      notation: "compact",
      maximumFractionDigits: 1
    }).format(value);
    const label =
      compact.length <= 8
        ? compact
        : new Intl.NumberFormat(opts.language ?? "de", {
            notation: "scientific",
            maximumFractionDigits: 1
          }).format(value);
    yTicks.push({ value, y, label });
  }
  const tickIntervals = Math.max(2, Math.min(ATF_MAX_CHART_TICKS - 1, Math.floor(plotW / 32)));
  const xStep = niceTickStep(xMax / tickIntervals);
  const xTicks: AtfXTick[] = [];
  for (let index = 0; index < ATF_MAX_CHART_TICKS && index * xStep <= xMax + 0.0001; index += 1) {
    const value = index * xStep;
    const clamped = Math.min(xMax, roundTo(value, 3));
    const x = left + (clamped / xMax) * plotW;
    xTicks.push({
      value: clamped,
      x,
      label: new Intl.NumberFormat(opts.language ?? "de", { maximumFractionDigits: 3 }).format(clamped)
    });
  }
  const xMinorTicks: AtfChartData["xMinorTicks"] = [];
  if ((xStep / xMax) * plotW >= 28) {
    for (let index = 0; index < ATF_MAX_CHART_TICKS; index += 1) {
      const value = roundTo((index + 0.5) * xStep, 4);
      if (value >= xMax) break;
      xMinorTicks.push({ value, x: left + (value / xMax) * plotW });
    }
  }
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    yTicks,
    xTicks,
    xMinorTicks,
    totalPath: smoothSvgPath(totalPoints),
    publicPath: smoothSvgPath(publicPoints),
    privatePath: smoothSvgPath(privatePoints),
    totalPoints,
    publicPoints,
    privatePoints
  };
};
