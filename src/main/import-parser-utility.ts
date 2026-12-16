import { performance } from "node:perf_hooks";
import {
  executeImportParserTask,
  isImportParserTask,
  type ImportParserMetrics,
  type ImportParserResponse,
  type SerializedImportParserError
} from "./import-parser-task";

const parentPort = process.parentPort;

const buildMetrics = (startedAt: number, heapUsedBeforeBytes: number): ImportParserMetrics => ({
  durationMs: Math.max(0, performance.now() - startedAt),
  heapUsedBeforeBytes,
  heapUsedAfterBytes: process.memoryUsage().heapUsed,
  peakRssBytes: process.resourceUsage().maxRSS * 1024
});

const serializeError = (error: unknown): SerializedImportParserError => ({
  name: error instanceof Error ? error.name : "Error",
  message: error instanceof Error ? error.message : String(error ?? "Unknown import parser error"),
  stack: error instanceof Error && typeof error.stack === "string" ? error.stack : null
});

if (!parentPort) {
  throw new Error("Import parser utility requires an Electron utility-process parent port.");
}

parentPort.once("message", (event) => {
  const startedAt = performance.now();
  const heapUsedBeforeBytes = process.memoryUsage().heapUsed;
  void (async () => {
    let response: ImportParserResponse;
    try {
      if (!isImportParserTask(event.data)) {
        throw new Error("Import parser utility received an invalid task.");
      }
      const result = await executeImportParserTask(event.data);
      response = { ok: true, result, metrics: buildMetrics(startedAt, heapUsedBeforeBytes) };
    } catch (error) {
      response = {
        ok: false,
        error: serializeError(error),
        metrics: buildMetrics(startedAt, heapUsedBeforeBytes)
      };
    }
    parentPort.postMessage(response);
  })();
});
