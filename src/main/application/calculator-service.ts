import type { CurrencyCode } from "../../shared/currency";
import { validateOutputPackage } from "./output-package-service";
import { validateRecipeIngredientMode } from "./recipe-mode-validation";
import { validateRecipeSources } from "./recipe-source-validation";
import { assertRecipeNameAvailable } from "./recipe-name";
import { encodeUserError } from "../../shared/user-error";
import type { VapiDB } from "../db";
import { createRecipeMixService } from "../recipe-mix-service";
import { calculationSaveSchema } from "../../shared/application/calculator-contract";
import { calculationSourcesMatch } from "../../shared/application/calculation-composition";

export const saveCalculation = (
  database: VapiDB,
  input: unknown,
  inventoryAutomationEnabled: boolean,
  currency: CurrencyCode
) => {
  const command = calculationSaveSchema.parse(input);
  return database.runIdempotentMutation("flat-calculation", command.operationId, command, () => {
    if (command.intent === "produce-premix" && (!command.recipe.is_premix || !command.fromStock))
      throw new Error(encodeUserError({ code: "MIX_INVALID" }));
    assertRecipeNameAvailable(database, command.recipe);
    const sources = validateRecipeSources(database, command);
    if (!calculationSourcesMatch(sources, command.sourceCompositions))
      throw new Error("RECIPE_COMPOSITION_CHANGED");
    validateRecipeIngredientMode(database, command);
    const shouldProduce =
      command.fromStock ||
      (!inventoryAutomationEnabled && !command.recipe.is_premix && command.startSteeping);
    let producedMl = 0;
    if (shouldProduce) {
      validateOutputPackage(
        database,
        command.recipe.id,
        command.recipe.is_premix ? "primary" : "finished",
        command.outputPackage
      );
      const result = createRecipeMixService({
        db: database,
        inventoryAutomationEnabled: () => inventoryAutomationEnabled
      }).recordRecipeMix(
        {
          currency,
          recipeId: command.recipe.id,
          amountMl: command.recipe.target_ml,
          amountMode: "calculation-basis",
          startSteeping: !command.recipe.is_premix,
          deductIngredientStock: command.fromStock,
          outputPackage: command.outputPackage
        },
        { recipe: command.recipe, lines: command.lines }
      );
      producedMl = result.producedBatchMl;
    } else {
      if (command.outputPackage) throw new Error("OUTPUT_PACKAGE_CHANGED");
      database.saveRecipeEdit(command.recipe, command.lines);
    }
    return { detail: database.getRecipeWithLines(command.recipe.id)!, producedMl };
  });
};
