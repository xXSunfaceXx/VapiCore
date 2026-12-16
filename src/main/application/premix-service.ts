import type { VapiDB } from "../db";
import { createPremixStockMixService } from "../premix-stock-mix-service";
import { premixCommandSchema, premixCommitSchema } from "../../shared/application/premix-contract";
import { unavailablePremixSources } from "../../shared/application/premix-sources";
import type { PremixMixCommand } from "../../shared/types";
import type { PremixStockIssue } from "../../shared/application/premix-contract";
import { encodeUserError } from "../../shared/user-error";

export function premixStockIssue(db: VapiDB, recipeId: string): PremixStockIssue | null {
  const recipe = db.getRecipeWithLines(recipeId)?.recipe;
  if (!recipe || Number(recipe.is_premix) !== 1) return null;
  if (!(Number(recipe.premix_stock_ml) > 0)) return "MIX_PREMIX_STOCK_EMPTY";
  if (Number(recipe.premix_track_inventory) !== 1) return "MIX_PREMIX_STOCK_EMPTY";
  return null;
}

function requirePremixStock(db: VapiDB, recipeId: string) {
  const code = premixStockIssue(db, recipeId);
  if (code) throw new Error(encodeUserError({ code }));
}

const unavailableSources = (db: VapiDB, command: PremixMixCommand) =>
  unavailablePremixSources(
    command,
    db.listIngredientsByIds(
      [
        command.selectedPgIngredientId,
        command.selectedVgIngredientId,
        command.selectedVpgIngredientId,
        command.selectedNicIngredientId
      ].filter((id): id is string => !!id)
    )
  );

export function previewPremixMix(db: VapiDB, input: unknown, inventoryAutomationEnabled: boolean) {
  const command = premixCommandSchema.parse(input);
  requirePremixStock(db, command.recipeId);
  const unavailable = unavailableSources(db, command);
  const preview = createPremixStockMixService({
    db,
    inventoryAutomationEnabled: () => inventoryAutomationEnabled
  }).previewMix(command);
  return unavailable.length
    ? { ...preview, canCommit: false, errors: [...preview.errors, "premixSourceUnavailable"] }
    : preview;
}

export function commitPremixMix(db: VapiDB, input: unknown, inventoryAutomationEnabled: boolean) {
  const command = premixCommitSchema.parse(input);
  return db.runIdempotentMutation("flat-premix-mix", command.operationId, command, () => {
    requirePremixStock(db, command.recipeId);
    if (unavailableSources(db, command).length) {
      throw new Error("Premix mix: preview changed. Selected source is no longer available.");
    }
    if (db.getRecipePackageManagementStatus().enabled !== Boolean(command.outputPackage)) {
      throw new Error("Premix mix: preview changed. Package management changed.");
    }
    return createPremixStockMixService({
      db,
      inventoryAutomationEnabled: () => inventoryAutomationEnabled
    }).commitMix(command);
  });
}
