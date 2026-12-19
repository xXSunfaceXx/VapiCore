import { randomUUID } from "node:crypto";
import type { CurrencyCode } from "../../shared/currency";
import { parseInput, ProfileServiceError, type ProfileCommandContext } from "./profile-command-context";
import type { WorkspacePage } from "../../shared/application/workspace-window-contract";
import { assertRecipeNameAvailable } from "./recipe-name";
import { getBaseMixContext, commitBaseMix } from "./base-mix-service";
import { saveLiquidDetails } from "./liquid-details-service";
import {
  readCalculatorDefaults,
  writeCalculatorDefaults,
  type createCalculatorDraftSession
} from "./calculator-state-service";
import { getOutputPackageContext } from "./output-package-service";
import { getRecipeRemixContext, previewRecipeRemix, commitRecipeRemix } from "./recipe-remix-service";
import {
  recordIdSchema,
  recipeRenameSchema,
  recipeRatingSchema
} from "../../shared/application/calculator-contract";
import { liquidEditSchema } from "../../shared/liquid-inventory";
import { saveCalculation } from "./calculator-service";
import { createPremixStockMixService } from "../premix-stock-mix-service";
import { premixCommandSchema, premixContextSchema } from "../../shared/application/premix-contract";
import { commitPremixMix, previewPremixMix, premixStockIssue } from "./premix-service";
import { storedRecipeJsonSchema } from "../../shared/contracts/stored-recipe-payload";

type MixingContext = ProfileCommandContext & {
  preferredCurrency: () => CurrencyCode;
  inventoryAutomationEnabled: () => boolean;
  calculatorDrafts: ReturnType<typeof createCalculatorDraftSession>;
};

export function createMixingCommands({
  run,
  requireDatabase,
  preferredCurrency,
  inventoryAutomationEnabled,
  calculatorDrafts
}: MixingContext) {
  return {
    getBaseMixContext: () =>
      run(() =>
        getBaseMixContext(requireDatabase(), {
          inventoryAutomationEnabled: inventoryAutomationEnabled(),
          currency: preferredCurrency()
        })
      ),
    commitBaseMix: (input: unknown) =>
      run(() =>
        commitBaseMix(requireDatabase(), input, {
          inventoryAutomationEnabled: inventoryAutomationEnabled(),
          currency: preferredCurrency()
        })
      ),
    getOutputPackageContext: (input: unknown) => run(() => getOutputPackageContext(requireDatabase(), input)),
    getRecipeRemixContext: (input: unknown) =>
      run(() =>
        getRecipeRemixContext(
          requireDatabase(),
          parseInput(recordIdSchema, input).id,
          inventoryAutomationEnabled()
        )
      ),
    previewRecipeRemix: (input: unknown) =>
      run(() =>
        previewRecipeRemix(requireDatabase(), input, inventoryAutomationEnabled(), preferredCurrency())
      ),
    commitRecipeRemix: (input: unknown) =>
      run(() => {
        return commitRecipeRemix(requireDatabase(), input, inventoryAutomationEnabled(), preferredCurrency());
      }),
    getPremixContext: (input: unknown) =>
      run(() => {
        const active = requireDatabase();
        const { id } = parseInput(recordIdSchema, input);
        const enabled = active.getRecipePackageManagementStatus().enabled;
        return premixContextSchema.parse({
          setup: createPremixStockMixService({ db: active }).getSetup(id),
          stockIssue: premixStockIssue(active, id),
          inventoryAutomationEnabled: inventoryAutomationEnabled(),
          packageManagementEnabled: enabled,
          currency: preferredCurrency(),
          containers: enabled ? active.listStorageContainers() : []
        });
      }),
    previewPremixMix: (input: unknown) =>
      run(() =>
        previewPremixMix(
          requireDatabase(),
          parseInput(premixCommandSchema, input),
          inventoryAutomationEnabled()
        )
      ),
    commitPremixMix: (input: unknown) =>
      run(() => commitPremixMix(requireDatabase(), input, inventoryAutomationEnabled())),
    getCalculatorDefaults: () => run(() => readCalculatorDefaults(requireDatabase())),
    saveCalculatorDefaults: (input: unknown) => run(() => writeCalculatorDefaults(requireDatabase(), input)),
    getCalculatorDraft: (page?: WorkspacePage | null) =>
      run(() => calculatorDrafts.read(requireDatabase(), page)),
    releaseCalculatorDraft: calculatorDrafts.release,
    saveCalculatorDraft: (input: unknown, page?: WorkspacePage | null) => {
      const write = calculatorDrafts.prepare(input, page);
      return run(() => write(requireDatabase()));
    },
    getCalculatorContext: () =>
      run(() => ({
        currency: preferredCurrency(),
        inventoryAutomationEnabled: inventoryAutomationEnabled(),
        recipePackageManagementEnabled: requireDatabase().getRecipePackageManagementStatus().enabled
      })),
    listRecipes: () => run(() => requireDatabase().listRecipes()),
    getRecipe: (input: unknown) =>
      run(() => requireDatabase().getRecipeWithLines(parseInput(recordIdSchema, input).id)),
    listLiquids: () => run(() => requireDatabase().listLiquids()),
    getLiquid: (input: unknown) =>
      run(() => requireDatabase().getLiquidSnapshot(parseInput(recordIdSchema, input).id)),
    saveLiquidDetails: (input: unknown) => run(() => saveLiquidDetails(requireDatabase(), input)),
    editLiquid: (input: unknown) =>
      run(() => requireDatabase().editLiquid(parseInput(liquidEditSchema, input))),
    rateRecipes: (input: unknown) =>
      run(() => {
        const command = parseInput(recipeRatingSchema, input);
        return requireDatabase().bulkUpdateRecipes({ ids: command.ids, patch: { rating: command.rating } });
      }),
    renameRecipe: (input: unknown) =>
      run(() => {
        const command = parseInput(recipeRenameSchema, input);
        const active = requireDatabase();
        return active.runIdempotentMutation("flat-recipe-rename", randomUUID(), command, () => {
          const detail = active.getRecipeWithLines(command.id);
          if (!detail) throw new ProfileServiceError("INVALID_INPUT");
          if (detail.recipe.row_revision !== command.expectedRevision)
            throw new Error("Recipe changed. Please refresh and retry.");
          const payload =
            detail.recipe.payload_json === null
              ? null
              : JSON.parse(storedRecipeJsonSchema.parse(detail.recipe.payload_json));
          const changed = {
            ...detail.recipe,
            name: command.name,
            payload_json:
              payload === null
                ? null
                : JSON.stringify({ ...payload, recipe: { ...payload.recipe, name: command.name } })
          };
          assertRecipeNameAvailable(active, changed);
          return active.saveRecipeEdit(changed, detail.lines);
        });
      }),
    saveCalculation: (input: unknown) =>
      run(() => saveCalculation(requireDatabase(), input, inventoryAutomationEnabled(), preferredCurrency()))
  };
}
