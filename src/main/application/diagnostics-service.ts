import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import { createDiagnosticsLog } from "./diagnostics-log";
import { buildDebugIssueReport } from "../debug-report";
import { classifyRendererReport } from "../renderer-report-classification";
import { writePrivateFileAtomic } from "../private-files";
import { exportPath } from "./exchange-files";
import {
  diagnosticsChangeSchema,
  diagnosticsOperationSchema,
  diagnosticsSaveSchema,
  diagnosticsStateSchema,
  diagnosticsReportSchema,
  rendererDiagnosticSchema,
  type DiagnosticsFault,
  type DiagnosticsReport
} from "../../shared/application/diagnostics-contract";

export class DiagnosticsError extends Error {
  constructor(readonly code: DiagnosticsFault) {
    super(code);
  }
}
export type DiagnosticsPorts = {
  pickReportFile: (options: { title: string; name: string }) => Promise<string | null>;
  copyReport: (content: string) => void | Promise<void>;
};
const preferencesKey = "app_preferences_v1";
const settingsKey = "vapi-settings-v2";
const readMode = (database: VapiDB) => {
  const preferences = JSON.parse(database.getAppState(preferencesKey) ?? "{}");
  const settings = JSON.parse(preferences[settingsKey] ?? "{}");
  const enabled = settings.debugMode !== false;
  return {
    preferences,
    settings,
    enabled,
    revision: createHash("sha256")
      .update(JSON.stringify([enabled, settings.debugRevision ?? null]))
      .digest("hex")
  };
};
export function createDiagnosticsService(deps: {
  directory: string;
  profileDirectory: string;
  applicationDirectory?: string;
  databasePath: () => string;
  access: <Value>(operation: (database: VapiDB) => Value | Promise<Value>) => Promise<Value>;
  language: () => string;
  nativeTitle: () => string;
  appVersion: string;
  envEnabled?: boolean;
  verifyLocation?: () => Promise<void>;
  ports?: DiagnosticsPorts;
  now?: () => number;
}) {
  const { file, write } = createDiagnosticsLog(deps.directory, deps.verifyLocation, {
    application: deps.applicationDirectory,
    profile: deps.profileDirectory
  });
  let epoch = 0;
  let recordingAllowed = false;
  let activeDatabase: VapiDB | null = null;
  let enabledMode = false;
  let exporting = false;
  let rateStarted = 0;
  let rateCount = 0;
  const now = deps.now ?? Date.now;
  const recent = new Map<string, number>();
  const previews = new Map<number, DiagnosticsReport>();
  const receipts = new Map<string, { signature: string; result: boolean }>();
  const owner = (value: number) => {
    if (!Number.isSafeInteger(value) || value < 1) throw new DiagnosticsError("DIAGNOSTICS_EXPIRED");
    return value;
  };
  const check = (captured: number) => {
    if (captured !== epoch) throw new DiagnosticsError("DIAGNOSTICS_EXPIRED");
  };
  const sync = (database: VapiDB | null, refresh = false) => {
    if (database !== activeDatabase || refresh) {
      activeDatabase = database;
      enabledMode = database ? readMode(database).enabled : false;
    }
    recordingAllowed = database !== null;
    const recording = recordingAllowed && (enabledMode || deps.envEnabled === true);
    if (file.enabled !== recording) file.configure(file.path, recording);
  };
  const state = async (database: VapiDB) => {
    sync(database, true);
    await file.flush();
    const mode = readMode(database);
    return diagnosticsStateSchema.parse({
      enabled: mode.enabled,
      envEnabled: deps.envEnabled === true,
      recording: file.enabled,
      revision: mode.revision,
      path: file.path,
      fileStatus: file.status,
      droppedEntries: file.droppedEntries
    });
  };
  const remember = (key: string, signature: string, result: boolean) => {
    receipts.set(key, { signature, result });
    while (receipts.size > 100) receipts.delete(receipts.keys().next().value!);
    return result;
  };
  const repeat = (key: string, signature: string) => {
    const receipt = receipts.get(key);
    if (receipt && receipt.signature !== signature) throw new DiagnosticsError("DIAGNOSTICS_CHANGED");
    return receipt;
  };
  return {
    sync,
    state: () => deps.access(state),
    copyLogPath: () =>
      deps.access(async () => {
        if (!deps.ports) throw new DiagnosticsError("DIAGNOSTICS_UNAVAILABLE");
        try {
          await deps.ports.copyReport(file.path);
        } catch {
          throw new DiagnosticsError("DIAGNOSTICS_IO");
        }
        return null;
      }),
    change: (ownerId: number, input: unknown) =>
      deps.access(async (database) => {
        const command = diagnosticsChangeSchema.parse(input);
        database.runIdempotentMutation(
          "flat-diagnostics-mode",
          command.operationId,
          { owner: owner(ownerId), ...command },
          () => {
            const mode = readMode(database);
            if (mode.revision !== command.expectedRevision) throw new DiagnosticsError("DIAGNOSTICS_CHANGED");
            mode.settings.debugMode = command.enabled;
            mode.settings.debugRevision = randomUUID();
            mode.preferences[settingsKey] = JSON.stringify(mode.settings);
            database.setAppState(preferencesKey, JSON.stringify(mode.preferences));
            return true;
          }
        );
        sync(database, true);
        if (command.enabled && file.status === "failed") file.configure(file.path, true);
        return state(database);
      }),
    tail: () =>
      deps.access(async (database) => {
        sync(database);
        try {
          const content = await file.readTail(800);
          return { content, state: await state(database) };
        } catch {
          throw new DiagnosticsError("DIAGNOSTICS_IO");
        }
      }),
    clear: (ownerId: number, input: unknown) =>
      deps.access(async (database) => {
        const command = diagnosticsOperationSchema.parse(input);
        const key = owner(ownerId) + ":" + command.operationId;
        if (!repeat(key, "clear")) {
          if (!(await file.clear())) throw new DiagnosticsError("DIAGNOSTICS_IO");
          remember(key, "clear", true);
        }
        return state(database);
      }),
    generate: (ownerId: number) =>
      deps.access(async (database) => {
        owner(ownerId);
        if (exporting) throw new DiagnosticsError("DIAGNOSTICS_BUSY");
        const meta = await state(database);
        const mode = readMode(database);
        let rawLog = "";
        let logReadStatus: "available" | "unavailable" = "available";
        try {
          rawLog = await file.readTail(2000);
        } catch {
          logReadStatus = "unavailable";
        }
        const generatedAt = new Date(now()).toISOString();
        const report = diagnosticsReportSchema.parse({
          token: randomUUID(),
          ...buildDebugIssueReport({
            appVersion: deps.appVersion,
            generatedAt,
            locale: deps.language(),
            runtimeSettings: {
              networkEnabled: mode.settings.networkEnabled === true,
              inventoryAutomationEnabled: mode.settings.inventoryAutomationEnabled === true,
              statisticsEnabled: mode.settings.statisticsEnabled === true,
              debugMode: mode.enabled
            },
            dbStats: {
              ...database.getOverviewStats(),
              dbBytes: fs.statSync(deps.databasePath()).size,
              dbCreatedAt: null
            },
            ramUsage: { rssBytes: process.memoryUsage().rss, measuredAt: generatedAt },
            debugMeta: { ...meta, enabled: meta.recording },
            rawLog,
            logReadStatus
          })
        });
        previews.set(ownerId, report);
        while (previews.size > 4) previews.delete(previews.keys().next().value!);
        return report;
      }),
    save: async (ownerId: number, input: unknown, destination: "file" | "clipboard" = "file") => {
      const command = diagnosticsSaveSchema.parse(input);
      const key = owner(ownerId) + ":" + command.operationId;
      const signature = destination + ":" + command.token;
      const captured = epoch;
      const prepared = await deps.access(() => {
        check(captured);
        const receipt = repeat(key, signature);
        if (receipt) return { receipt };
        if (exporting) throw new DiagnosticsError("DIAGNOSTICS_BUSY");
        const preview = previews.get(ownerId);
        if (preview?.token !== command.token) throw new DiagnosticsError("DIAGNOSTICS_EXPIRED");
        if (!deps.ports) throw new DiagnosticsError("DIAGNOSTICS_UNAVAILABLE");
        exporting = true;
        return { preview, title: deps.nativeTitle() };
      });
      if (prepared.receipt) return prepared.receipt.result;
      try {
        if (destination === "clipboard")
          return await deps.access(async () => {
            check(captured);
            try {
              await deps.ports!.copyReport(prepared.preview!.content);
            } catch {
              throw new DiagnosticsError("DIAGNOSTICS_IO");
            }
            return remember(key, signature, true);
          });
        const filename = await deps.ports!.pickReportFile({
          title: prepared.title!,
          name: prepared.preview!.fileName
        });
        return await deps.access(async () => {
          check(captured);
          if (previews.get(ownerId)?.token !== command.token)
            throw new DiagnosticsError("DIAGNOSTICS_EXPIRED");
          if (!filename) return remember(key, signature, false);
          try {
            const target = exportPath(filename, "txt", deps.profileDirectory);
            const logRelative = path.relative(fs.realpathSync(deps.directory), target);
            if (
              !logRelative ||
              (!logRelative.startsWith(".." + path.sep) &&
                logRelative !== ".." &&
                !path.isAbsolute(logRelative))
            )
              throw new DiagnosticsError("DIAGNOSTICS_IO");
            await writePrivateFileAtomic(target, prepared.preview!.content);
          } catch {
            throw new DiagnosticsError("DIAGNOSTICS_IO");
          }
          return remember(key, signature, true);
        });
      } finally {
        if (captured === epoch) exporting = false;
      }
    },
    accept: (input: unknown) => {
      if (!recordingAllowed || !file.enabled || file.status === "failed") return false;
      const event = rendererDiagnosticSchema.parse(input);
      const timestamp = now();
      if (timestamp - rateStarted >= 60000 || timestamp < rateStarted) {
        rateStarted = timestamp;
        rateCount = 0;
      }
      if (rateCount >= 120) return false;
      const signature = createHash("sha256").update(JSON.stringify(event)).digest("hex");
      const previous = recent.get(signature);
      if (previous !== undefined && timestamp - previous < 2500) return false;
      recent.set(signature, timestamp);
      while (recent.size > 240) recent.delete(recent.keys().next().value!);
      rateCount += 1;
      if (event.source === "navigation" || event.source === "factor-settings") {
        write("INFO", "ui:" + event.source, event);
        return true;
      }
      const duration = "durationMs" in event ? event.durationMs : null;
      const classified = classifyRendererReport(event.source, duration);
      const names = {
        "ui-long-task": "Long task detected",
        "ui-input-latency": "Input latency",
        "ui-event-loop-lag": "Renderer event loop lag"
      };
      const metadata =
        "durationMs" in event
          ? {
              source: event.source,
              context: "main-app",
              message: `${names[event.source]}: ${Math.round(event.durationMs / 10) * 10}ms`
            }
          : { ...event, context: "main-app" };
      write(classified.level === "error" ? "ERROR" : "WARN", classified.event, metadata);
      return true;
    },
    record: write,
    reset: () => {
      epoch += 1;
      exporting = false;
      previews.clear();
      receipts.clear();
      recent.clear();
      rateStarted = now();
      rateCount = 0;
      sync(null);
    },
    close: () => {
      recordingAllowed = false;
      return file.close();
    }
  };
}
