import { ingredientCostPerMl as effectiveIngredientCostPerMl } from "../shared/domain/money/ingredient-cost";
import { currencyOrEuro } from "../shared/currency";
import { createHash, randomUUID } from "node:crypto";
import type {
  IngredientRow,
  IngredientStockUpdate,
  MixBatchCommit,
  MixBatchComponentRow,
  PremixMixCommitCommand,
  PremixMixCommand,
  PremixMixComponent,
  PremixMixIngredientOption,
  PremixMixPreview,
  PremixMixRequirement,
  PremixMixResult,
  PremixMixSetup,
  PremixStockMixCommit,
  RecipeDetail
} from "../shared/types";
import { PG_DENSITY_G_PER_ML } from "../shared/constants";
import { unavailablePremixSources } from "../shared/application/premix-sources";
import { premixProfileError, type PremixInventoryProfile } from "./premix-inventory-profile";
import { MixPreviewChangedError } from "./mix-preview-error";
import { calculateMixPreview, unavailableAmounts } from "../shared/domain/mixing/mix-preview";
import { multiplyMoneyMicros, toMoneyMicros } from "../shared/domain/money/fixed-point";
import { clamp, roundTo } from "../shared/utils/math";

type PremixStockMixDb = {
  getRecipeWithLines: (id: string) => RecipeDetail | null;
  listIngredients: () => IngredientRow[];
  getPremixInventoryProfile: (recipeId: string, amountMl?: number) => PremixInventoryProfile | null;
  commitPremixStockMix: (commit: PremixStockMixCommit) => void;
};

type StoredRecipePayload = {
  target?: {
    selectedPgIngredientId?: unknown;
    selectedVgIngredientId?: unknown;
    selectedNicIngredientId?: unknown;
    selectedVpgIngredientId?: unknown;
  };
};

type BuiltPremixPlan = {
  preview: PremixMixPreview;
  commit: PremixStockMixCommit;
};

const normalizeOptionalId = (value: unknown) => {
  const normalized = String(value ?? "").trim();
  return normalized.length > 0 ? normalized : null;
};

const normalizeStockMl = (ingredient: Pick<IngredientRow, "stock_ml"> | null | undefined) => {
  if (!ingredient || ingredient.stock_ml === null || ingredient.stock_ml === undefined) return null;
  const stockMl = Number(ingredient.stock_ml);
  return Number.isFinite(stockMl) && stockMl >= 0 ? roundTo(stockMl, 6) : null;
};

const normalizeAvailableStockMl = normalizeStockMl;

const finiteNumberOr = (value: unknown, fallback: number) => {
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : fallback;
};

const parseStoredPayload = (payloadJson: string | null | undefined): StoredRecipePayload => {
  const raw = String(payloadJson ?? "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as StoredRecipePayload) : {};
  } catch {
    return {};
  }
};

const createBatchId = () => "premix-use:" + randomUUID();

export type MixSourceRow = Pick<
  IngredientRow,
  "id" | "name" | "manufacturer" | "kind" | "stock_ml" | "nic_strength_mg_ml" | "pg_pct" | "vg_pct"
>;

const ingredientOption = (ingredient: MixSourceRow): PremixMixIngredientOption => ({
  id: ingredient.id,
  name: ingredient.name,
  manufacturer: ingredient.manufacturer,
  kind: ingredient.kind,
  stockMl: normalizeAvailableStockMl(ingredient),
  nicStrengthMgMl:
    ingredient.nic_strength_mg_ml === null || ingredient.nic_strength_mg_ml === undefined
      ? null
      : Math.max(0, Number(ingredient.nic_strength_mg_ml) || 0),
  pgPct: clamp(Number(ingredient.pg_pct) || 0, 0, 100),
  vgPct: clamp(Number(ingredient.vg_pct) || 0, 0, 100)
});

const sortIngredientOptions = (options: PremixMixIngredientOption[]) =>
  options.sort((left, right) =>
    `${left.manufacturer} ${left.name}`.localeCompare(`${right.manufacturer} ${right.name}`, undefined, {
      sensitivity: "base"
    })
  );

export function mixSourceOptions(ingredients: readonly MixSourceRow[]) {
  const pg = sortIngredientOptions(
    ingredients.filter((ingredient) => ingredient.kind === "PG").map(ingredientOption)
  );
  const vg = sortIngredientOptions(
    ingredients.filter((ingredient) => ingredient.kind === "VG").map(ingredientOption)
  );
  const vpg = sortIngredientOptions(
    ingredients.filter((ingredient) => ingredient.kind === "Other").map(ingredientOption)
  );
  const nicotine = sortIngredientOptions(
    ingredients.filter((ingredient) => ingredient.kind === "Nicotine").map(ingredientOption)
  );
  return { pg, vg, vpg, nicotine };
}

const resolveDefaultIngredientId = (
  requestedId: unknown,
  options: PremixMixIngredientOption[]
): string | null => {
  const normalizedId = normalizeOptionalId(requestedId);
  if (normalizedId && options.some((option) => option.id === normalizedId)) return normalizedId;
  const stocked = options.filter((option) => option.stockMl !== null && option.stockMl > 0);
  return stocked.length === 1 ? (stocked[0]?.id ?? null) : null;
};

const syntheticPremixIngredient = (
  recipeId: string,
  recipeName: string,
  profile: PremixInventoryProfile
): IngredientRow => ({
  id: `premix-stock:${recipeId}`,
  name: recipeName,
  manufacturer: "",
  kind: "Flavor",
  carrier: profile.pgPct >= 99.999 ? "PG" : profile.vgPct >= 99.999 ? "VG" : "Mixed",
  pg_pct: profile.pgPct,
  vg_pct: profile.vgPct,
  nic_strength_mg_ml: profile.nicStrengthMgMl > 0 ? profile.nicStrengthMgMl : null,
  density_g_ml: profile.densityGml,
  user_single_pct: null,
  user_recommended_pct: null,
  user_max_pct: null,
  steep_days: null,
  steep_days_max: null,
  vendor: null,
  purchase_date: null,
  purchase_cost: null,
  purchase_volume_ml: null,
  cost_per_ml: null,
  stock_ml: null,
  low_stock_threshold_ml: null,
  url: null,
  shop_url: null,
  notes: null,
  rating: 0,
  is_active: 1,
  is_stashed: 1,
  category: null,
  categories_csv: null,
  atf_stats_json: null,
  atf_stats_updated_at: null
});

const shortageFor = (input: {
  key: PremixMixRequirement["key"];
  itemId: string | null;
  name: string;
  manufacturer?: string;
  requiredMl: number;
  availableMl: number | null;
}): PremixMixRequirement | null => {
  const requiredMl = Math.max(0, roundTo(input.requiredMl, 6));
  if (requiredMl <= 0) return null;
  const availableMl = input.availableMl === null ? null : Math.max(0, roundTo(input.availableMl, 6));
  const shortfallMl = availableMl === null ? requiredMl : Math.max(0, roundTo(requiredMl - availableMl, 6));
  if (input.itemId && availableMl !== null && shortfallMl === 0) return null;
  return {
    key: input.key,
    itemId: input.itemId,
    name: input.name,
    manufacturer: input.manufacturer ?? "",
    requiredMl,
    availableMl,
    shortfallMl
  };
};

const componentCost = (ingredient: IngredientRow | null, amountMl: number) => {
  const raw = effectiveIngredientCostPerMl(ingredient);
  const unitCostMicros = raw === null || raw === undefined ? null : toMoneyMicros(raw);
  const totalCostMicros = multiplyMoneyMicros(unitCostMicros, roundTo(amountMl, 6));
  return {
    unitCostMicros,
    totalCostMicros,
    complete: totalCostMicros !== null
  };
};

export const createPremixStockMixService = (deps: {
  db: PremixStockMixDb;
  now?: () => Date;
  inventoryAutomationEnabled?: () => boolean;
}) => {
  const now = deps.now ?? (() => new Date());

  const loadContext = (recipeIdRaw: string) => {
    const recipeId = String(recipeIdRaw ?? "").trim();
    if (!recipeId) throw new Error("Premix mix: missing recipe ID.");
    const detail = deps.db.getRecipeWithLines(recipeId);
    if (!detail?.recipe) throw new Error("Premix mix: recipe not found.");
    if (Number(detail.recipe.is_premix ?? 0) !== 1) {
      throw new Error("Premix mix: selected recipe is not a premix.");
    }
    if (detail.recipe.premix_stock_unit === "legacy-unknown") {
      throw new Error("Premix mix: legacy premix stock requires review.");
    }
    const ingredients = deps.db.listIngredients();
    const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
    const payload = parseStoredPayload(detail.recipe.payload_json);
    return { recipeId, detail, ingredients, ingredientsById, payload };
  };

  const getSetup = (recipeIdRaw: string): PremixMixSetup => {
    const context = loadContext(recipeIdRaw);
    const { pg, vg, vpg, nicotine } = mixSourceOptions(context.ingredients);
    const recipe = context.detail.recipe;
    return {
      recipeId: context.recipeId,
      recipeName: String(recipe.name ?? "").trim() || "Premix",
      premixStockMl:
        Number(recipe.premix_track_inventory ?? 0) === 1
          ? Math.max(0, roundTo(Number(recipe.premix_stock_ml) || 0, 3))
          : null,
      defaults: {
        targetMl: Math.max(0.001, roundTo(Number(recipe.target_ml) || 100, 3)),
        targetNicMgMl: Math.max(0, roundTo(Number(recipe.target_nic_mg_ml) || 0, 2)),
        targetPgPct: clamp(roundTo(finiteNumberOr(recipe.target_pg_pct, 50), 2), 0, 100),
        targetVgPct: clamp(roundTo(finiteNumberOr(recipe.target_vg_pct, 50), 2), 0, 100),
        nicBaseOnlyMode: false,
        selectedPgIngredientId: resolveDefaultIngredientId(
          context.payload.target?.selectedPgIngredientId,
          pg
        ),
        selectedVgIngredientId: resolveDefaultIngredientId(
          context.payload.target?.selectedVgIngredientId,
          vg
        ),
        selectedVpgIngredientId: resolveDefaultIngredientId(
          context.payload.target?.selectedVpgIngredientId,
          vpg
        ),
        selectedNicIngredientId: resolveDefaultIngredientId(
          context.payload.target?.selectedNicIngredientId,
          nicotine
        )
      },
      options: { pg, vg, vpg, nicotine }
    };
  };

  const buildPlan = (command: PremixMixCommand): BuiltPremixPlan => {
    const deductIngredientStock = deps.inventoryAutomationEnabled?.() ?? true;
    const context = loadContext(command.recipeId);
    const recipe = context.detail.recipe;
    const recipeName = String(recipe.name ?? "").trim() || "Premix";
    let profile = deps.db.getPremixInventoryProfile(context.recipeId);
    if (!profile) throw premixProfileError();
    const syntheticId = `premix-stock:${context.recipeId}`;
    const synthetic = syntheticPremixIngredient(context.recipeId, recipeName, profile);
    const allowedIngredient = (idRaw: string | null, kind: IngredientRow["kind"]) => {
      const id = normalizeOptionalId(idRaw);
      const ingredient = id ? (context.ingredientsById.get(id) ?? null) : null;
      return ingredient?.kind === kind ? ingredient : null;
    };
    const pgIngredient = allowedIngredient(command.selectedPgIngredientId, "PG");
    const vgIngredient = allowedIngredient(command.selectedVgIngredientId, "VG");
    const vpgIngredient = allowedIngredient(command.selectedVpgIngredientId, "Other");
    const nicotineIngredient = allowedIngredient(command.selectedNicIngredientId, "Nicotine");
    const selectedPgIngredientId = pgIngredient?.id ?? null;
    const selectedVgIngredientId = vgIngredient?.id ?? null;
    const selectedVpgIngredientId = vpgIngredient?.id ?? null;
    const selectedNicIngredientId = nicotineIngredient?.id ?? null;
    const targetMl = Math.max(0, roundTo(Number(command.targetMl), 3));
    const targetPgPct = clamp(roundTo(Number(command.targetPgPct), 2), 0, 100);
    const targetVgPct = clamp(roundTo(Number(command.targetVgPct), 2), 0, 100);
    const ingredientsForCalculation: Record<string, IngredientRow> = {
      [syntheticId]: synthetic
    };
    for (const ingredient of [pgIngredient, vgIngredient, vpgIngredient, nicotineIngredient]) {
      if (ingredient) ingredientsForCalculation[ingredient.id] = ingredient;
    }
    const calculation = calculateMixPreview(
      ingredientsForCalculation,
      [{ id: "premix-stock", aromaId: syntheticId, percent: profile.percent }],
      {
        totalMl: targetMl,
        targetNicMgPerMl: Math.max(0, roundTo(Number(command.targetNicMgMl), 2)),
        targetPgPct,
        targetVgPct,
        nicBaseOnlyMode: Boolean(command.nicBaseOnlyMode),
        vpgOnlyMode: Boolean(command.vpgOnlyMode),
        nicBaseStrength: Math.max(0, Number(nicotineIngredient?.nic_strength_mg_ml) || 0),
        nicBaseCarrier: nicotineIngredient?.carrier ?? "PG",
        nicBaseDensity: Math.max(0.0001, Number(nicotineIngredient?.density_g_ml) || PG_DENSITY_G_PER_ML),
        nicPgPct: nicotineIngredient ? clamp(Number(nicotineIngredient.pg_pct) || 0, 0, 100) : 100,
        nicVgPct: nicotineIngredient ? clamp(Number(nicotineIngredient.vg_pct) || 0, 0, 100) : 0,
        precedence: recipe.precedence === "VG" ? "VG" : "PG",
        isPreMix: false,
        allowNicInPreMix: true,
        selectedPgIngredientId: selectedPgIngredientId ?? undefined,
        selectedVgIngredientId: selectedVgIngredientId ?? undefined,
        selectedVpgIngredientId: selectedVpgIngredientId ?? undefined,
        selectedNicIngredientId: selectedNicIngredientId ?? undefined
      }
    );
    const requiredPremixMl = Math.max(0, roundTo(calculation.lines["premix-stock"]?.ml ?? 0, 6));
    profile = deps.db.getPremixInventoryProfile(context.recipeId, requiredPremixMl) ?? profile;
    const requiredPremixGrams = roundTo(requiredPremixMl * profile.densityGml, 6);
    const stockTracked = Number(recipe.premix_track_inventory ?? 0) === 1;
    const stockBeforeMl = stockTracked ? Math.max(0, roundTo(Number(recipe.premix_stock_ml) || 0, 6)) : 0;
    const stockAvailableMl = stockTracked ? stockBeforeMl : null;
    const requirements = [
      shortageFor({
        key: "premix",
        itemId: stockTracked ? context.recipeId : null,
        name: recipeName,
        requiredMl: requiredPremixMl,
        availableMl: stockAvailableMl
      }),
      shortageFor({
        key: "nicotine",
        itemId: selectedNicIngredientId,
        name: nicotineIngredient?.name ?? "Nikotin",
        manufacturer: nicotineIngredient?.manufacturer,
        requiredMl: calculation.totals.nicBaseMl,
        availableMl: normalizeAvailableStockMl(nicotineIngredient)
      }),
      shortageFor({
        key: "vpg",
        itemId: selectedVpgIngredientId,
        name: vpgIngredient?.name ?? "VPG",
        manufacturer: vpgIngredient?.manufacturer,
        requiredMl: calculation.totals.vpgMl,
        availableMl: normalizeAvailableStockMl(vpgIngredient)
      }),
      shortageFor({
        key: "pg",
        itemId: selectedPgIngredientId,
        name: pgIngredient?.name ?? "PG",
        manufacturer: pgIngredient?.manufacturer,
        requiredMl: calculation.totals.pgMl,
        availableMl: normalizeAvailableStockMl(pgIngredient)
      }),
      shortageFor({
        key: "vg",
        itemId: selectedVgIngredientId,
        name: vgIngredient?.name ?? "VG",
        manufacturer: vgIngredient?.manufacturer,
        requiredMl: calculation.totals.vgMl,
        availableMl: normalizeAvailableStockMl(vgIngredient)
      })
    ].filter(
      (entry): entry is PremixMixRequirement =>
        entry !== null && (deductIngredientStock || entry.key === "premix")
    );
    const externalComponents = [
      {
        key: "nicotine" as const,
        ingredient: nicotineIngredient,
        role: "nicotine-base" as const,
        ml: calculation.totals.nicBaseMl,
        grams: calculation.totals.nicBaseGrams
      },
      {
        key: "vpg" as const,
        ingredient: vpgIngredient,
        role: "vpg-base" as const,
        ml: calculation.totals.vpgMl,
        grams: calculation.totals.vpgGrams
      },
      {
        key: "pg" as const,
        ingredient: pgIngredient,
        role: "pg-base" as const,
        ml: calculation.totals.pgMl,
        grams: calculation.totals.pgGrams
      },
      {
        key: "vg" as const,
        ingredient: vgIngredient,
        role: "vg-base" as const,
        ml: calculation.totals.vgMl,
        grams: calculation.totals.vgGrams
      }
    ].filter((entry) => roundTo(entry.ml, 6) > 0);
    const components: PremixMixComponent[] = [
      {
        key: "premix",
        name: recipeName,
        manufacturer: "",
        percent: targetMl > 0 ? roundTo((requiredPremixMl / targetMl) * 100, 4) : 0,
        ml: requiredPremixMl,
        grams: requiredPremixGrams
      },
      ...externalComponents.map((entry) => ({
        key: entry.key,
        name: entry.ingredient?.name ?? entry.key.toUpperCase(),
        manufacturer: entry.ingredient?.manufacturer ?? "",
        percent: targetMl > 0 ? roundTo((entry.ml / targetMl) * 100, 4) : 0,
        ml: roundTo(entry.ml, 6),
        grams: roundTo(entry.grams, 6)
      }))
    ];
    const costs = externalComponents.map((entry) => ({
      ...componentCost(entry.ingredient, entry.ml),
      entry
    }));
    const currency = currencyOrEuro(
      String(command.currency ?? "")
        .trim()
        .toUpperCase()
    );
    const premixUnitCostMicros = profile.currency === currency ? profile.unitCostMicros : null;
    const premixCostMicros = multiplyMoneyMicros(premixUnitCostMicros, requiredPremixMl);
    const costMicros = costs.reduce(
      (total, cost) => total + (cost.totalCostMicros ?? 0),
      premixCostMicros ?? 0
    );
    const costComplete = premixCostMicros !== null && costs.every((cost) => cost.complete);
    const errors = [...calculation.errors];
    const sources = [pgIngredient, vgIngredient, vpgIngredient, nicotineIngredient].filter(
      (row): row is IngredientRow => row !== null
    );
    if (unavailablePremixSources(command, sources).length) errors.push("premixSourceUnavailable");
    if (targetMl <= 0) errors.push("ui.warnings.invalidVolume");
    const uniqueErrors = Array.from(new Set(errors));
    const mixedAt = now().toISOString();
    const batchId = createBatchId();
    const batchComponents: MixBatchComponentRow[] = [
      {
        batch_id: batchId,
        line_no: 1,
        item_id: context.recipeId,
        role: "premix-stock",
        item_name_snapshot: recipeName,
        manufacturer_snapshot: "",
        item_kind_snapshot: "premix",
        amount_ml: requiredPremixMl,
        tracked_ml: requiredPremixMl,
        untracked_ml: 0,
        unit_cost_micros: premixUnitCostMicros,
        total_cost_micros: premixCostMicros,
        currency,
        cost_status: premixCostMicros === null ? "unknown" : "known",
        component_snapshot_json: JSON.stringify({
          operation: "premix-stock-consumption",
          recipeId: context.recipeId,
          recipeName,
          profile
        })
      },
      ...costs.map<MixBatchComponentRow>((cost, index) => {
        const { entry } = cost;
        return {
          batch_id: batchId,
          line_no: index + 2,
          item_id: entry.ingredient?.id ?? null,
          role: entry.role,
          item_name_snapshot: entry.ingredient?.name ?? entry.key.toUpperCase(),
          manufacturer_snapshot: entry.ingredient?.manufacturer ?? "",
          item_kind_snapshot: entry.ingredient?.kind ?? entry.key,
          amount_ml: roundTo(entry.ml, 6),
          tracked_ml: deductIngredientStock ? roundTo(entry.ml, 6) : 0,
          untracked_ml: deductIngredientStock ? 0 : roundTo(entry.ml, 6),
          unit_cost_micros: cost.unitCostMicros,
          total_cost_micros: cost.totalCostMicros,
          currency,
          cost_status: cost.complete ? "known" : "unknown",
          component_snapshot_json: JSON.stringify({
            operation: "premix-stock-mix",
            ingredient: entry.ingredient,
            role: entry.role,
            amountMl: roundTo(entry.ml, 6)
          })
        };
      })
    ];
    const consumptionByIngredient = new Map<string, number>();
    for (const entry of externalComponents) {
      if (!deductIngredientStock) continue;
      const ingredientId = entry.ingredient?.id;
      if (!ingredientId) continue;
      consumptionByIngredient.set(
        ingredientId,
        roundTo((consumptionByIngredient.get(ingredientId) ?? 0) + entry.ml, 6)
      );
    }
    const ingredientStockUpdates: IngredientStockUpdate[] = [];
    for (const [ingredientId, consumedMl] of consumptionByIngredient) {
      const ingredient = context.ingredientsById.get(ingredientId);
      const expectedStockMl = normalizeStockMl(ingredient);
      if (expectedStockMl === null) continue;
      ingredientStockUpdates.push({
        ingredientId,
        expectedStockMl,
        stockMl: roundTo(Math.max(0, expectedStockMl - consumedMl), 6)
      });
    }
    const stockAfterMl = roundTo(Math.max(0, stockBeforeMl - requiredPremixMl), 6);
    const premixPgMl = requiredPremixMl * (profile.pgPct / 100);
    const premixVgMl = requiredPremixMl * (profile.vgPct / 100);
    const actualPgMl =
      premixPgMl +
      calculation.totals.nicBaseMl * (calculation.totals.nicPgPctUsed / 100) +
      calculation.totals.vpgPgMl +
      calculation.totals.pgMl;
    const actualVgMl =
      premixVgMl +
      calculation.totals.nicBaseMl * (calculation.totals.nicVgPctUsed / 100) +
      calculation.totals.vpgVgMl +
      calculation.totals.vgMl;
    const preview: PremixMixPreview = {
      previewToken: "",
      recipeId: context.recipeId,
      recipeName,
      flavorPercent: roundTo(profile.percent, 3),
      requiredPremixMl: roundTo(requiredPremixMl, 3),
      requiredPremixGrams: roundTo(requiredPremixGrams, 3),
      targetMl,
      achievedNicMgMl: roundTo(calculation.totals.nicAchievedMgPerMl, 3),
      achievedPgPct: targetMl > 0 ? roundTo((actualPgMl / targetMl) * 100, 2) : 0,
      achievedVgPct: targetMl > 0 ? roundTo((actualVgMl / targetMl) * 100, 2) : 0,
      totalGrams: roundTo(calculation.totals.sumGrams, 3),
      stockBeforeMl: roundTo(stockBeforeMl, 3),
      stockAfterMl: roundTo(stockAfterMl, 3),
      components,
      shortages: requirements,
      errors: uniqueErrors,
      canCommit: uniqueErrors.length === 0 && requirements.length === 0,
      costMicros,
      currency,
      costComplete
    };
    if (uniqueErrors.length)
      Object.assign(preview, unavailableAmounts(), {
        requiredPremixMl: 0,
        requiredPremixGrams: 0,
        stockAfterMl: preview.stockBeforeMl
      });
    preview.previewToken = createHash("sha256")
      .update(
        JSON.stringify({
          preview,
          recipe,
          lines: context.detail.lines,
          profile,
          ingredients: ingredientsForCalculation,
          ingredientStockUpdates,
          deductIngredientStock
        })
      )
      .digest("hex");
    const mixBatch: MixBatchCommit = {
      batch: {
        id: batchId,
        recipe_id: context.recipeId,
        recipe_name_snapshot: recipeName,
        recipe_kind_snapshot: "premix",
        calculation_basis_ml: targetMl,
        produced_ml: targetMl,
        added_to_stock_ml: 0,
        total_cost_micros: costMicros,
        currency,
        cost_complete: costComplete ? 1 : 0,
        legacy_data: 0,
        mixed_at: mixedAt,
        recipe_snapshot_json: JSON.stringify({
          operation: "premix-stock-mix",
          startSteeping: true,
          deductIngredientStock,
          actual: {
            nicMgMl: preview.achievedNicMgMl,
            pgPct: preview.achievedPgPct,
            vgPct: preview.achievedVgPct
          },
          recipe: context.detail.recipe,
          lines: context.detail.lines,
          command,
          profile,
          calculation: calculation.totals
        })
      },
      components: batchComponents
    };
    return {
      preview,
      commit: {
        recipeId: context.recipeId,
        deductIngredientStock,
        expectedRecipeUpdatedAt:
          typeof recipe.updated_at === "string" && recipe.updated_at.trim() ? recipe.updated_at.trim() : null,
        expectedRecipeRevision: recipe.row_revision,
        expectedInventoryProfile: JSON.stringify(profile),
        expectedPremixStockMl: stockBeforeMl,
        premixStockMl: stockAfterMl,
        ingredientStockUpdates,
        mixBatch
      }
    };
  };

  const previewMix = (command: PremixMixCommand): PremixMixPreview => buildPlan(command).preview;

  const commitMix = (command: PremixMixCommitCommand): PremixMixResult => {
    const plan = buildPlan(command);
    if (!plan.preview.canCommit) {
      throw new Error("Premix mix: requirements are not satisfied.");
    }
    if (command.previewToken !== plan.preview.previewToken) {
      throw new MixPreviewChangedError(
        "Premix mix: preview changed. Please request a new preview before mixing."
      );
    }
    deps.db.commitPremixStockMix({ ...plan.commit, outputPackage: command.outputPackage });
    return {
      ...plan.preview,
      batchId: plan.commit.mixBatch.batch.id,
      mixedAt: plan.commit.mixBatch.batch.mixed_at
    };
  };

  return { getSetup, previewMix, commitMix };
};
