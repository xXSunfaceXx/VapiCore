import { createHash } from "node:crypto";
import { unavailableAmounts } from "../../shared/domain/mixing/mix-preview";
import { calculateMixCarrierTotals } from "../../shared/domain/mixing/calculate-mix";
import { mixSourceOptions } from "../premix-stock-mix-service";
import { unavailablePremixSources } from "../../shared/application/premix-sources";
import { calculationSource } from "../../shared/application/calculation-composition";
import { buildRecipeCalculationInput } from "../recipe-calculation-input";
import type { VapiDB } from "../db";
import type { CurrencyCode, RecipeDetail, RecordRecipeMixCommand } from "../../shared/types";
import { createRecipeMixService } from "../recipe-mix-service";
import { encodeUserError } from "../../shared/user-error";
import {
  recipeRemixCommandSchema,
  recipeRemixContextSchema,
  recipeRemixPreviewInputSchema,
  type RecipeRemixSources,
  type RecipeRemixPreview
} from "../../shared/application/recipe-remix-contract";
import { getOutputPackageContext, validateOutputPackage } from "./output-package-service";
import { recipeIngredientModeConflict, validateRecipeIngredientMode } from "./recipe-mode-validation";
import { validateRecipeSources, recipeSourceRequirements, sourcesMatch } from "./recipe-source-validation";

function savedPayload(detail: NonNullable<RecipeDetail>) {
  try {
    const value = JSON.parse(detail.recipe.payload_json ?? "{}");
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as { target?: Record<string, unknown> })
      : {};
  } catch {
    return {};
  }
}

function initialSources(detail: NonNullable<RecipeDetail>): RecipeRemixSources {
  const input = buildRecipeCalculationInput(detail.recipe, savedPayload(detail), detail.recipe.target_ml);
  return {
    selectedPgIngredientId: input.selectedPgIngredientId ?? null,
    selectedVgIngredientId: input.selectedVgIngredientId ?? null,
    selectedVpgIngredientId: input.selectedVpgIngredientId ?? null,
    selectedNicIngredientId: input.selectedNicIngredientId ?? null,
    nicBaseOnlyMode: !!input.nicBaseOnlyMode,
    vpgOnlyMode: !input.nicBaseOnlyMode && !!input.vpgOnlyMode,
    targetPgPct: input.targetPgPct,
    targetVgPct: input.targetVgPct,
    targetNicMgMl: input.targetNicMgPerMl
  };
}

export function getRecipeRemixContext(db: VapiDB, recipeId: string, inventoryAutomationEnabled: boolean) {
  const detail = db.getRecipeWithLines(recipeId);
  if (!detail || detail.recipe.is_premix) throw new Error("RECIPE_REMIX_CHANGED");
  return recipeRemixContextSchema.parse({
    detail,
    inventoryAutomationEnabled,
    sources: initialSources(detail),
    options: mixSourceOptions(db.listRecipeMixSources()),
    output: getOutputPackageContext(db, { recipeId, inventoryKind: "finished" })
  });
}

type PreviewRequest = ReturnType<typeof recipeRemixPreviewInputSchema.parse>;
function buildRemix(
  db: VapiDB,
  request: PreviewRequest,
  automation: boolean,
  currency: CurrencyCode,
  stored: NonNullable<RecipeDetail>
) {
  const source = request.sources;
  const payload = savedPayload(stored);
  const { targetNicMgMl, ...selection } = source;
  const target = {
    ...payload.target,
    ...selection,
    selectedNicIngredientId:
      targetNicMgMl > 0 || source.nicBaseOnlyMode ? source.selectedNicIngredientId : null,
    selectedPgIngredientId:
      source.nicBaseOnlyMode || source.vpgOnlyMode ? null : source.selectedPgIngredientId,
    selectedVgIngredientId:
      source.nicBaseOnlyMode || source.vpgOnlyMode ? null : source.selectedVgIngredientId,
    selectedVpgIngredientId: source.nicBaseOnlyMode ? null : source.selectedVpgIngredientId,
    totalMl: request.amountMl,
    targetNicMgPerMl: targetNicMgMl
  };
  const recipe = {
    ...stored.recipe,
    target_ml: request.amountMl,
    target_pg_pct: source.targetPgPct,
    target_vg_pct: source.targetVgPct,
    target_nic_mg_ml: source.targetNicMgMl,
    payload_json: JSON.stringify({ ...payload, target })
  };
  const working = { recipe, lines: stored.lines };
  const command: RecordRecipeMixCommand = {
    recipeId: request.recipeId,
    amountMl: request.amountMl,
    amountMode: "produced-volume",
    startSteeping: true,
    deductIngredientStock: request.fromStock,
    currency
  };
  const service = createRecipeMixService({ db, inventoryAutomationEnabled: () => automation });
  const plan = service.planRecipeMix(command, working);
  const rows = plan.stockRequirements.filter((row) => row.requiredMl > 0);
  const carrier = calculateMixCarrierTotals(plan.calculation, request.amountMl);
  const errors = [...plan.calculation.errors];
  const modeConflict = recipeIngredientModeConflict(db, working);
  if (modeConflict && !errors.includes(modeConflict)) errors.push(modeConflict);
  const sourceChanged =
    unavailablePremixSources(
      { ...source, recipeId: recipe.id, targetMl: request.amountMl },
      plan.actualIngredients
    ).length > 0 ||
    (request.fromStock &&
      !sourcesMatch(
        recipeSourceRequirements(working),
        new Map(plan.actualIngredients.map((row) => [row.id, row]))
      ));
  if (sourceChanged) errors.push("premixSourceUnavailable");
  const totals = plan.calculation.totals;
  const preview: RecipeRemixPreview = {
    targetMl: request.amountMl,
    totalGrams: rows.some((row) => row.grams === null) ? null : totals.sumGrams,
    achievedPgPct: (carrier.pgMl / request.amountMl) * 100,
    achievedVgPct: (carrier.vgMl / request.amountMl) * 100,
    achievedNicMgMl: totals.nicAchievedMgPerMl,
    costMicros: rows.reduce((sum, row) => sum + (row.totalCostMicros ?? 0), 0),
    costComplete: rows.every((row) => row.totalCostMicros !== null),
    currency,
    components: rows.map((row) => ({
      key: row.key,
      kind: row.kind,
      name: row.ingredientName,
      manufacturer: row.manufacturer,
      ml: row.requiredMl,
      grams: row.grams,
      percent: (row.requiredMl / request.amountMl) * 100
    })),
    errors,
    shortages: plan.stockShortages,
    canCommit: !errors.length && !plan.stockShortages.length,
    previewToken: ""
  };
  if (errors.length) Object.assign(preview, unavailableAmounts());
  preview.previewToken = createHash("sha256")
    .update(
      JSON.stringify({ request, preview, rows, compositions: plan.actualIngredients.map(calculationSource) })
    )
    .digest("hex");
  return {
    preview,
    commit(startSteeping: boolean, outputPackage: RecordRecipeMixCommand["outputPackage"]) {
      if (sourceChanged) throw new Error("RECIPE_SOURCE_CHANGED");
      if (errors.length) throw new Error(encodeUserError({ code: "MIX_INVALID" }));
      return service.recordPlannedMix(
        { ...command, startSteeping: request.fromStock || startSteeping, outputPackage },
        plan,
        true
      );
    }
  };
}

export function previewRecipeRemix(db: VapiDB, input: unknown, automation: boolean, currency: CurrencyCode) {
  const request = recipeRemixPreviewInputSchema.parse(input);
  const stored = db.getRecipeWithLines(request.recipeId);
  if (!stored || stored.recipe.is_premix || stored.recipe.row_revision !== request.expectedRevision)
    throw new Error("RECIPE_REMIX_CHANGED");
  return buildRemix(db, request, automation, currency, stored).preview;
}

export function commitRecipeRemix(
  db: VapiDB,
  input: unknown,
  inventoryAutomationEnabled: boolean,
  currency: CurrencyCode = "EUR"
) {
  const command = recipeRemixCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-recipe-remix", command.operationId, command, () => {
    const detail = db.getRecipeWithLines(command.recipeId);
    if (!detail || detail.recipe.is_premix || detail.recipe.row_revision !== command.expectedRevision)
      throw new Error("RECIPE_REMIX_CHANGED");
    if (inventoryAutomationEnabled && !command.fromStock)
      throw new Error(encodeUserError({ code: "MIX_STOCK_REQUIRED" }));
    validateOutputPackage(db, command.recipeId, "finished", command.outputPackage);
    if (command.sources && command.previewToken) {
      const prepared = buildRemix(
        db,
        {
          recipeId: command.recipeId,
          expectedRevision: command.expectedRevision,
          amountMl: command.amountMl,
          fromStock: command.fromStock,
          sources: command.sources
        },
        inventoryAutomationEnabled,
        currency,
        detail
      );
      if (prepared.preview.previewToken !== command.previewToken) throw new Error("RECIPE_REMIX_CHANGED");
      return { producedMl: prepared.commit(command.startSteeping, command.outputPackage).producedBatchMl };
    }
    if (command.fromStock) validateRecipeSources(db, detail);
    validateRecipeIngredientMode(db, detail);
    if (command.fromStock) {
      const result = createRecipeMixService({
        db,
        inventoryAutomationEnabled: () => inventoryAutomationEnabled
      }).recordRecipeMix({
        recipeId: command.recipeId,
        amountMl: command.amountMl,
        amountMode: "produced-volume",
        startSteeping: true,
        deductIngredientStock: true,
        currency,
        outputPackage: command.outputPackage
      });
      return { producedMl: result.producedBatchMl };
    }
    db.recordRecipeOutput({
      operationId: command.operationId,
      recipeId: command.recipeId,
      expectedRevision: command.expectedRevision,
      expectedUpdatedAt: detail.recipe.updated_at ?? null,
      amountMl: command.amountMl,
      startSteeping: command.startSteeping,
      outputPackage: command.outputPackage
    });
    return { producedMl: command.amountMl };
  });
}
