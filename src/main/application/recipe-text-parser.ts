import type { UtilityProcess } from "electron";
import { recipeTextSchema } from "../../shared/application/recipe-input-contract";
import { recipeExportPayloadSchema } from "../../shared/contracts/recipe-exchange";
import { runExchangeUtility } from "./exchange-utility";

export function parseRecipeTextInUtility(text: string, fork: () => UtilityProcess, timeoutMs = 30_000) {
  const input = recipeTextSchema.parse(text);
  return runExchangeUtility(input, fork, timeoutMs, recipeExportPayloadSchema);
}
