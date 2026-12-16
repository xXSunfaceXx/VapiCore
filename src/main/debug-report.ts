import os from "os";
import type { AppDbStats, DebugIssueReport, DebugMeta, RamUsage, RuntimeSettings } from "../shared/types";
import { summarizeDiagnosticEvent } from "./debug-report-events";
import { MAX_LOG_RECORD_BYTES, MAX_LOG_TAIL_BYTES } from "./debug-log-file";

type DebugMetaSnapshot = DebugMeta & {
  envEnabled: boolean;
};

type BuildDebugIssueReportDeps = {
  appVersion: string;
  generatedAt: string;
  locale: string;
  runtimeSettings: RuntimeSettings;
  dbStats: AppDbStats;
  ramUsage: RamUsage;
  debugMeta: DebugMetaSnapshot;
  rawLog: string;
  logReadStatus?: "available" | "unavailable";
};

type ParsedLogLine = {
  timestamp: string | null;
  level: "DEBUG" | "INFO" | "WARN" | "ERROR";
  message: string;
  meta: string;
  source: string | null;
};

const LOG_LEVELS = ["DEBUG", "INFO", "WARN", "ERROR"] as const;

const bytesToMiB = (value: number) => `${(Math.max(0, Number(value) || 0) / (1024 * 1024)).toFixed(2)} MiB`;

const toStamp = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  const pad = (input: number) => String(input).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(
    date.getUTCMinutes()
  )}${pad(date.getUTCSeconds())}`;
};

const buildIssueFileName = (generatedAt: string) => `vapicore-issue-report-${toStamp(generatedAt)}.txt`;

const limitLines = (raw: string, maxLines: number) => {
  const bounded = raw.slice(-MAX_LOG_TAIL_BYTES);
  const complete = raw.length > bounded.length ? bounded.slice(bounded.indexOf("\n") + 1) : bounded;
  const lines = complete
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0 && line.length <= MAX_LOG_RECORD_BYTES);
  if (lines.length <= maxLines) return lines;
  return lines.slice(lines.length - maxLines);
};

const parseLogLines = (rawLog: string): ParsedLogLine[] => {
  const rows = limitLines(rawLog, 3000);
  const parsed: ParsedLogLine[] = [];
  for (const row of rows) {
    const cleaned = row.trim();
    const match = cleaned.match(/^(\S+)\s+\[(DEBUG|INFO|WARN|ERROR)\]\s+([^|]+?)(?:\s+\|\s+(.*))?$/);
    if (!match) continue;
    const stamp = match[1]!;
    const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stamp) ? Date.parse(stamp) : NaN;
    const timestamp = Number.isFinite(time) && new Date(time).toISOString() === stamp ? stamp : null;
    const level = match[2] as ParsedLogLine["level"];
    const message = String(match[3] ?? "").trim();
    const meta = String(match[4] ?? "").trim();
    const diagnostic = summarizeDiagnosticEvent(message, meta);
    parsed.push({
      timestamp,
      level,
      message: diagnostic.event,
      meta: diagnostic.summary,
      source: diagnostic.source
    });
  }
  return parsed;
};

const topEntries = (rows: ParsedLogLine[], limit: number) => {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.level}: ${row.message}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
};

const formatEvent = (row: ParsedLogLine) =>
  `${row.timestamp ? row.timestamp + " | " : ""}${row.level} | ${row.message}${row.meta ? ` | ${row.meta}` : ""}`;

const levelCount = (rows: ParsedLogLine[], level: ParsedLogLine["level"]) =>
  rows.filter((row) => row.level === level).length;

const collectRendererSignalCounts = (rows: ParsedLogLine[]) => {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if ((row.message !== "renderer:error" && row.message !== "renderer:perf") || !row.source) continue;
    counts.set(row.source, (counts.get(row.source) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

const normalizeLocale = (value: string) => {
  const trimmed = String(value ?? "").trim();
  return /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(trimmed) ? trimmed : "unknown";
};

export const buildDebugIssueReport = (deps: BuildDebugIssueReportDeps): DebugIssueReport => {
  const { appVersion, generatedAt, locale, runtimeSettings, dbStats, ramUsage, debugMeta, rawLog } = deps;

  const parsedLogs = parseLogLines(rawLog);
  const top = topEntries(parsedLogs, 20);
  const recentWarnings = parsedLogs
    .filter((row) => row.level === "WARN" || row.level === "ERROR")
    .slice(-70)
    .map(formatEvent);
  const recentActions = parsedLogs
    .filter(
      (row) =>
        row.message.startsWith("action:") ||
        row.message.startsWith("ui:") ||
        row.message === "ipc:handler-failed"
    )
    .slice(-40)
    .map(formatEvent);
  const rendererSignals = collectRendererSignalCounts(parsedLogs);
  const fileName = buildIssueFileName(generatedAt);

  const lines: string[] = [];
  lines.push("VapiCore Issue Debug Report");
  lines.push("ReportSchema: v2");
  lines.push(`GeneratedAt: ${generatedAt}`);
  lines.push(`Locale: ${normalizeLocale(locale)}`);
  lines.push("");
  lines.push("[Environment]");
  lines.push(
    `AppVersion=${/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-z0-9.-]+)?$/i.test(appVersion) ? appVersion : "unknown"}`
  );
  lines.push(`Platform=${process.platform}`);
  lines.push(`Arch=${process.arch}`);
  lines.push(`Node=${process.versions.node}`);
  lines.push(`Electron=${process.versions.electron}`);
  lines.push(`Chrome=${process.versions.chrome}`);
  lines.push(`Kernel=${os.release()}`);
  lines.push(`CPUCount=${Math.max(1, os.cpus().length)}`);
  lines.push(`TZOffsetMin=${new Date().getTimezoneOffset()}`);
  lines.push("");
  lines.push("[RuntimeSettings]");
  lines.push(`networkEnabled=${runtimeSettings.networkEnabled ? "1" : "0"}`);
  lines.push(`inventoryAutomationEnabled=${runtimeSettings.inventoryAutomationEnabled ? "1" : "0"}`);
  lines.push(`statisticsEnabled=${runtimeSettings.statisticsEnabled ? "1" : "0"}`);
  lines.push(`debugMode=${runtimeSettings.debugMode ? "1" : "0"}`);
  lines.push("");
  lines.push("[Database]");
  lines.push(`ingredients=${Math.max(0, Math.trunc(Number(dbStats.ingredientsCount) || 0))}`);
  lines.push(`recipes=${Math.max(0, Math.trunc(Number(dbStats.recipesCount) || 0))}`);
  lines.push(`premixes=${Math.max(0, Math.trunc(Number(dbStats.premixesCount) || 0))}`);
  lines.push(`dbSize=${bytesToMiB(dbStats.dbBytes)}`);
  lines.push(`atfCatalogCount=${Math.max(0, Math.trunc(Number(dbStats.atfCatalogCount) || 0))}`);
  const catalogDate = dbStats.atfCatalogUpdatedAt;
  lines.push(
    `atfCatalogUpdatedAt=${catalogDate && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(catalogDate) && Number.isFinite(Date.parse(catalogDate)) ? catalogDate : "null"}`
  );
  lines.push("");
  lines.push("[Memory]");
  lines.push(`rss=${bytesToMiB(ramUsage.rssBytes)}`);
  lines.push(`measuredAt=${ramUsage.measuredAt}`);
  lines.push("");
  lines.push("[DebugLog]");
  lines.push(`modeEnabled=${debugMeta.enabled ? "1" : "0"}`);
  lines.push(`envEnabled=${debugMeta.envEnabled ? "1" : "0"}`);
  lines.push(`fileStatus=${debugMeta.fileStatus}`);
  lines.push(`tailRead=${deps.logReadStatus ?? "available"}`);
  lines.push(`droppedEntries=${debugMeta.droppedEntries}`);
  lines.push("counts=log events, not distinct incidents; bounded recent excerpt only");
  lines.push(`parsedLines=${parsedLogs.length}`);
  for (const level of LOG_LEVELS) {
    lines.push(`${level.toLowerCase()}Count=${levelCount(parsedLogs, level)}`);
  }
  lines.push("");
  lines.push("[TopEvents]");
  if (top.length === 0) {
    lines.push("none");
  } else {
    for (const [entry, count] of top) {
      lines.push(`${count}x | ${entry}`);
    }
  }
  lines.push("");
  lines.push("[RendererSignals]");
  if (rendererSignals.length === 0) {
    lines.push("none");
  } else {
    for (const [signal, count] of rendererSignals) {
      lines.push(`${count}x | ${signal}`);
    }
  }
  lines.push("");
  lines.push("[RecentWarnError]");
  if (recentWarnings.length === 0) {
    lines.push("none");
  } else {
    lines.push(...recentWarnings);
  }
  lines.push("", "[RecentActions]", ...(recentActions.length ? recentActions : ["none"]));
  lines.push("");
  lines.push("[Privacy]");
  lines.push(
    "Log export uses allowlisted technical event fields only, without free text, stacks, paths or UI labels."
  );
  lines.push("Local logs are not anonymous and may contain private data. Existing logs are not rewritten.");
  lines.push("Review this report before sharing. Nothing is uploaded automatically.");
  lines.push("Do not attach raw local files or screenshots with personal data.");

  return {
    fileName,
    generatedAt,
    content: lines.join("\n")
  };
};
