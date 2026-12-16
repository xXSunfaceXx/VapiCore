import { performance } from "node:perf_hooks";
import { parseImportParserResult } from "./import-parser-contract";
import type { UtilityProcess } from "electron";
import type {
  ImportParserMetrics,
  ImportParserResponse,
  ImportParserResults,
  ImportParserTask
} from "./import-parser-task";

const DEFAULT_TIMEOUT_MS = 120_000;
const MAIN_LAG_PROBE_MS = 25;

export type ImportParserRunMetrics = ImportParserMetrics & {
  mainEventLoopLagMs: number;
};

type ImportParserServiceOptions = {
  utilityModulePath: string;
  forkUtility: (modulePath: string) => UtilityProcess;
  timeoutMs?: number;
  onMetrics?: (kind: ImportParserTask["kind"], metrics: ImportParserRunMetrics) => void;
};

const isImportParserResponse = (value: unknown): value is ImportParserResponse => {
  if (!value || typeof value !== "object") return false;
  const response = value as { ok?: unknown; metrics?: unknown; result?: unknown; error?: unknown };
  if (typeof response.ok !== "boolean" || !response.metrics || typeof response.metrics !== "object")
    return false;
  const metrics = response.metrics as Partial<ImportParserMetrics>;
  if (
    !Number.isFinite(metrics.durationMs) ||
    !Number.isFinite(metrics.heapUsedBeforeBytes) ||
    !Number.isFinite(metrics.heapUsedAfterBytes) ||
    !Number.isFinite(metrics.peakRssBytes)
  ) {
    return false;
  }
  if (response.ok) return "result" in response;
  if (!response.error || typeof response.error !== "object") return false;
  const error = response.error as { name?: unknown; message?: unknown; stack?: unknown };
  return (
    typeof error.name === "string" &&
    typeof error.message === "string" &&
    (error.stack === null || typeof error.stack === "string")
  );
};

const restoreRemoteError = (response: Extract<ImportParserResponse, { ok: false }>) => {
  const error = new Error(response.error.message);
  error.name = response.error.name || "Error";
  if (response.error.stack) error.stack = response.error.stack;
  return error;
};

export const createImportParserService = (options: ImportParserServiceOptions) => {
  const run = <TKind extends ImportParserTask["kind"]>(
    task: Extract<ImportParserTask, { kind: TKind }>
  ): Promise<ImportParserResults[TKind]> => {
    return new Promise((resolve, reject) => {
      const child = options.forkUtility(options.utilityModulePath);
      const timeoutMs = Math.max(1000, Math.trunc(options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
      let settled = false;
      let expectedProbeAt = performance.now() + MAIN_LAG_PROBE_MS;
      let maxMainEventLoopLagMs = 0;

      const lagProbe = setInterval(() => {
        const now = performance.now();
        maxMainEventLoopLagMs = Math.max(maxMainEventLoopLagMs, now - expectedProbeAt);
        expectedProbeAt = now + MAIN_LAG_PROBE_MS;
      }, MAIN_LAG_PROBE_MS);

      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        clearInterval(lagProbe);
        child.kill();
        reject(new Error(`Import parser utility timed out after ${timeoutMs} ms.`));
      }, timeoutMs);

      const finish = () => {
        clearTimeout(timeout);
        clearInterval(lagProbe);
      };

      child.once("message", (message) => {
        if (settled) return;
        settled = true;
        finish();
        child.kill();
        if (!isImportParserResponse(message)) {
          reject(new Error("Import parser utility returned an invalid response."));
          return;
        }
        options.onMetrics?.(task.kind, {
          ...message.metrics,
          mainEventLoopLagMs: Math.max(0, maxMainEventLoopLagMs)
        });
        if (!message.ok) {
          reject(restoreRemoteError(message));
          return;
        }
        try {
          resolve(parseImportParserResult(task.kind, message.result));
        } catch (error) {
          reject(error);
        }
      });

      child.once("error", (type, location) => {
        if (settled) return;
        settled = true;
        finish();
        reject(new Error(`Import parser utility failed (${type}${location ? ` at ${location}` : ""}).`));
      });

      child.once("exit", (code) => {
        if (settled) return;
        settled = true;
        finish();
        reject(new Error(`Import parser utility exited before responding (code ${code}).`));
      });

      child.once("spawn", () => {
        if (settled) return;
        try {
          child.postMessage(task);
        } catch (error) {
          settled = true;
          finish();
          child.kill();
          reject(error);
        }
      });
    });
  };

  return {
    parseTemplateIngredients: (filePath: string) => run({ kind: "stash-template", filePath }),
    parseTemplateRecipes: (filePath: string) => run({ kind: "recipe-template", filePath }),
    parseAtfStash: (filePath: string) => run({ kind: "stash-atf", filePath }),
    parseElrStash: (filePath: string) => run({ kind: "stash-elr", filePath }),
    parseVccStash: (filePath: string) => run({ kind: "stash-vcc", filePath }),
    parseRecipeFile: (filePath: string) => run({ kind: "recipe-file", filePath })
  };
};
