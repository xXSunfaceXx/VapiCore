import type { RendererErrorReport } from "../shared/types";

export const RENDERER_EVENT_LOOP_LAG_ERROR_MS = 800;
export const RENDERER_INPUT_LATENCY_ERROR_MS = 450;

export type RendererReportClassification = {
  event: "renderer:perf" | "renderer:error";
  level: "warn" | "error";
};

export const classifyRendererReport = (
  source: RendererErrorReport["source"],
  durationMs: number | null
): RendererReportClassification => {
  if (source === "ui-event-loop-lag") {
    return {
      event: "renderer:perf",
      level: (durationMs ?? 0) >= RENDERER_EVENT_LOOP_LAG_ERROR_MS ? "error" : "warn"
    };
  }
  if (source === "ui-long-task") {
    return { event: "renderer:perf", level: "warn" };
  }
  if (source === "ui-input-latency") {
    return {
      event: "renderer:perf",
      level: (durationMs ?? 0) >= RENDERER_INPUT_LATENCY_ERROR_MS ? "error" : "warn"
    };
  }
  if (source === "console-error") {
    return { event: "renderer:error", level: "warn" };
  }
  return { event: "renderer:error", level: "error" };
};
