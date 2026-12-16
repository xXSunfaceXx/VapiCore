import { z } from "zod";

export const zoomFactorSchema = z.number().finite().min(0.8).max(1.8).multipleOf(0.01);
export const scalePreferencesSchema = z.object({ auto: z.boolean(), factor: zoomFactorSchema }).strict();
export const zoomRequestSchema = z.object({ factor: zoomFactorSchema, resizeWindow: z.boolean() }).strict();
export type ScalePreferences = z.infer<typeof scalePreferencesSchema>;
export type ZoomRequest = z.infer<typeof zoomRequestSchema>;
export type ZoomCommand = "increase" | "decrease" | "reset";
export const zoomCommandChannel = "vapicore:viewport:command";
export const zoomOptions = Array.from({ length: 11 }, (_, index) => (index + 8) / 10);
export const clampZoom = (value: number) =>
  Math.min(1.8, Math.max(0.8, Math.round((Number.isFinite(value) ? value : 1) * 100) / 100));
export const recommendedZoom = (width: number, height: number) =>
  clampZoom(Math.round(Math.min(1, Math.max(1, width) / 1400, Math.max(1, height) / 900) * 10) / 10);

export function readScalePreferences(preferences: Record<string, string>): ScalePreferences {
  const raw = preferences["vapi-ui-scale"];
  const factor = raw?.trim() ? Number(raw) : NaN;
  const mode = preferences["vapi-ui-scale-auto"];
  return {
    auto: mode === "1" || (mode !== "0" && !Number.isFinite(factor)),
    factor: clampZoom(factor)
  };
}

export function writeScalePreferences(preferences: Record<string, string>, value: ScalePreferences) {
  const next: Record<string, string> = { ...preferences, "vapi-ui-scale-auto": value.auto ? "1" : "0" };
  if (value.auto) delete next["vapi-ui-scale"];
  else next["vapi-ui-scale"] = String(value.factor);
  return next;
}
