import type { UtilityProcess } from "electron";
import { detectedKindsSchema, detectionPathSchema } from "./import-detection";
import { runExchangeUtility } from "./exchange-utility";

export function detectImportInUtility(text: string, fork: () => UtilityProcess, timeoutMs = 30_000) {
  const input = detectionPathSchema.parse(text);
  return runExchangeUtility(input, fork, timeoutMs, detectedKindsSchema);
}
