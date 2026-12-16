import { z } from "zod";
import { databaseFactorKindSchema } from "./database-factor-contract";
import { workspacePageSchema } from "./workspace-window-contract";

export const diagnosticsFaultSchema = z.enum([
  "DIAGNOSTICS_IO",
  "DIAGNOSTICS_CHANGED",
  "DIAGNOSTICS_EXPIRED",
  "DIAGNOSTICS_BUSY",
  "DIAGNOSTICS_UNAVAILABLE"
]);
export type DiagnosticsFault = z.infer<typeof diagnosticsFaultSchema>;
export const diagnosticsStateSchema = z
  .object({
    enabled: z.boolean(),
    envEnabled: z.boolean(),
    recording: z.boolean(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    path: z.string().min(1).max(4096),
    fileStatus: z.enum(["disabled", "opening", "ready", "failed"]),
    droppedEntries: z.number().int().nonnegative()
  })
  .strict();
export type DiagnosticsState = z.infer<typeof diagnosticsStateSchema>;
export const diagnosticsChangeSchema = z
  .object({
    operationId: z.uuid(),
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    enabled: z.boolean()
  })
  .strict();
export const diagnosticsOperationSchema = z.object({ operationId: z.uuid() }).strict();
export const diagnosticsTailSchema = z
  .object({
    state: diagnosticsStateSchema,
    content: z.string().max(524400)
  })
  .strict();
export const diagnosticsReportSchema = z
  .object({
    token: z.uuid(),
    fileName: z.string().regex(/^vapicore-issue-report-[0-9-]+\.txt$/),
    generatedAt: z.iso.datetime(),
    content: z.string().max(262144)
  })
  .strict();
export const diagnosticsSaveSchema = z.object({ token: z.uuid(), operationId: z.uuid() }).strict();
export type DiagnosticsChange = z.infer<typeof diagnosticsChangeSchema>;
export type DiagnosticsReport = z.infer<typeof diagnosticsReportSchema>;
export type DiagnosticsSave = z.infer<typeof diagnosticsSaveSchema>;
export const rendererDiagnosticSchema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("navigation"), page: workspacePageSchema }),
  z.strictObject({
    source: z.literal("factor-settings"),
    step: z.enum(["opened", "selected", "dismissed"]),
    method: databaseFactorKindSchema
  }),
  z
    .object({
      source: z.enum(["ui-long-task", "ui-input-latency", "ui-event-loop-lag"]),
      durationMs: z.number().finite().min(0).max(3600000)
    })
    .strict(),
  z
    .object({
      source: z.enum(["console-error", "error-boundary", "window-error", "unhandled-rejection"]),
      message: z.string().max(4000),
      stack: z.string().max(20000).nullable(),
      line: z.number().int().min(0).max(10000000).nullable(),
      col: z.number().int().min(0).max(10000000).nullable()
    })
    .strict()
]);
export type RendererDiagnostic = z.infer<typeof rendererDiagnosticSchema>;
