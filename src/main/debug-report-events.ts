import { USER_ERROR_CODES } from "../shared/user-error";
import { profileCommands, profileErrorSchema } from "../shared/application/profile-bridge";
import { databaseFactorKindSchema } from "../shared/application/database-factor-contract";
import { workspacePageSchema } from "../shared/application/workspace-window-contract";
import {
  diagnosticActionEvents,
  diagnosticCardIssues,
  diagnosticListActions
} from "./application/diagnostic-actions";

const SAFE_APP_CHANNELS = new Set(Object.keys(profileCommands).map((command) => "app:" + command));

const SAFE_EVENTS = new Set([
  ...diagnosticActionEvents,
  "ui:navigation",
  "ui:factor-settings",
  "atf:catalog:retry",
  "atf:catalog:failed",
  "atf:catalog:completed",
  "atf:catalog:partial",
  "atf:catalog:cancelled",
  "database-lifecycle-warning",
  "backup-protection-failed",
  "backup-create-failed",
  "renderer:error",
  "renderer:perf",
  "ipc:handler-failed",
  "app:startup failed",
  "db:shutdown-finalize failed",
  "process:uncaughtException",
  "process:unhandledRejection",
  "renderer:process-gone",
  "fatal:dialog failed",
  "window:closed",
  "app:window-all-closed",
  "ipc:draft:load"
]);
const SAFE_SOURCES = new Set([
  "console-error",
  "error-boundary",
  "window-error",
  "unhandled-rejection",
  "ui-event-loop-lag",
  "ui-long-task",
  "ui-input-latency"
]);
const SAFE_WINDOWS = new Set(["main-app", "setup-window", "popup-window"]);
const SAFE_CHANNEL_GROUPS = new Set([
  "app",
  "db",
  "debug",
  "recipe",
  "recipes",
  "premix",
  "stash",
  "window",
  "windows"
]);
const SAFE_ERROR_CODES = new Set<string>([
  ...USER_ERROR_CODES,
  "EACCES",
  "EPERM",
  "ENOENT",
  "ENOSPC",
  "EISDIR",
  "ENOTDIR",
  "EIO",
  "EMFILE",
  "SQLITE_BUSY",
  "SQLITE_BUSY_SNAPSHOT",
  "SQLITE_BUSY_RECOVERY",
  "SQLITE_BUSY_TIMEOUT",
  "SQLITE_LOCKED",
  "SQLITE_LOCKED_SHAREDCACHE",
  "SQLITE_LOCKED_VTAB",
  "SQLITE_IOERR",
  "SQLITE_READONLY",
  "SQLITE_FULL",
  "SQLITE_CORRUPT",
  "SQLITE_NOTADB",
  "SQLITE_CONSTRAINT",
  "SQLITE_CANTOPEN",
  "SQLITE_ERROR"
]);

export const diagnosticErrorCode = (value: unknown) => {
  if (!value || typeof value !== "object" || !("code" in value)) return "unavailable";
  return typeof value.code === "string" &&
    (SAFE_ERROR_CODES.has(value.code) || profileErrorSchema.shape.code.safeParse(value.code).success)
    ? value.code
    : "unavailable";
};

export const summarizeDiagnosticEvent = (message: string, rawMeta: string) => {
  const event = SAFE_EVENTS.has(message) ? message : "other-event";
  let source: string | null = null;
  const summary: Record<string, string | number> = {};
  try {
    const meta: unknown = JSON.parse(rawMeta);
    if (meta && typeof meta === "object" && !Array.isArray(meta)) {
      const fields = meta as Record<string, unknown>;
      if (
        (event === "renderer:error" || event === "renderer:perf") &&
        typeof fields.source === "string" &&
        SAFE_SOURCES.has(fields.source)
      ) {
        source = fields.source;
        summary.source = source;
        const windowName =
          typeof fields.context === "string" ? (fields.context.split(" | ", 1)[0] ?? "") : "";
        if (SAFE_WINDOWS.has(windowName)) summary.window = windowName;
        if (source.startsWith("ui-") && typeof fields.message === "string") {
          const duration = fields.message.match(/(?:detected|latency|lag):\s*(\d+(?:\.\d+)?)ms/);
          if (duration) summary.durationMs = Math.min(3_600_000, Math.round(Number(duration[1])));
        }
      }
      if (event === "ipc:handler-failed" || event.startsWith("action:")) {
        const group = typeof fields.channel === "string" ? (fields.channel.split(":", 1)[0] ?? "") : "";
        if (SAFE_CHANNEL_GROUPS.has(group)) summary.channelGroup = group;
        if (typeof fields.channel === "string" && SAFE_APP_CHANNELS.has(fields.channel))
          summary.channel = fields.channel;
        if (databaseFactorKindSchema.safeParse(fields.method).success)
          summary.method = fields.method as string;
        if (typeof fields.action === "string" && diagnosticListActions.some((a) => a === fields.action))
          summary.action = fields.action;
        if (typeof fields.reason === "string" && diagnosticCardIssues.some((r) => r === fields.reason))
          summary.reason = fields.reason;
        if (event === "ipc:handler-failed") {
          const code = diagnosticErrorCode(fields.error);
          if (code !== "unavailable") summary.code = code;
        }
      }
      if (event === "ui:navigation" && workspacePageSchema.safeParse(fields.page).success)
        summary.page = fields.page as string;
      if (event === "ui:factor-settings") {
        if (["opened", "selected", "dismissed"].some((s) => s === fields.step))
          summary.step = fields.step as string;
        if (databaseFactorKindSchema.safeParse(fields.method).success)
          summary.method = fields.method as string;
      }
      if (event.startsWith("atf:catalog:")) {
        for (const key of [
          "offset",
          "attempt",
          "delayMs",
          "updatedFlavors",
          "updatedVendors",
          "updatedStatistics",
          "newFlavors",
          "newVendors",
          "skippedEntries",
          "skippedStatistics",
          "unmatchedIngredients"
        ] as const) {
          const value = fields[key];
          if (typeof value === "number" && Number.isFinite(value) && value >= 0)
            summary[key] = Math.min(10000000, Math.trunc(value));
        }
        if (
          typeof fields.reason === "string" &&
          ["storage", "rate-limit", "timeout", "transport", "http", "invalid-response"].includes(
            fields.reason
          )
        )
          summary.reason = fields.reason;
      }
    }
  } catch {
    return { event, source, summary: "" };
  }
  return {
    event,
    source,
    summary: Object.entries(summary)
      .map(([key, value]) => `${key}=${value}`)
      .join(" ")
  };
};
