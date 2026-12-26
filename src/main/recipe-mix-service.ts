import { randomUUID } from "node:crypto";
import { calculateMixPreview } from "../shared/domain/mixing/mix-preview";
import { currentRecipeSource } from "../shared/ingredient-composition";
import { ingredientCostPerMl as effectiveIngredientCostPerMl } from "../shared/domain/money/ingredient-cost";
import { currencyOrEuro } from "../shared/currency";
import type {
  IngredientRow,
  IngredientStockUpdate,
  MixBatchCommit,
  MixBatchComponentRow,
  RecipeDetail,
  RecipeLineRow,
  RecipePackageOutputTarget,
  RecipeRow,
  RecordRecipeMixCommand,
  RecordRecipeMixResult
} from "../shared/types";
import { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "../shared/constants";
import {
  calcRecipe,
  calculateMixCarrierTotals,
  type RecipeLine
} from "../shared/domain/mixing/calculate-mix";
import { buildRecipeCalculationInput as buildCalculationInput } from "./recipe-calculation-input";
import { clamp, roundTo } from "../shared/utils/math";
import { encodeUserError } from "../shared/user-error";
import { multiplyMoneyMicros, toMoneyMicros } from "../shared/domain/money/fixed-point";
import {
  createRecipeMixStockShortageError,
  findRecipeMixStockShortages
} from "../shared/domain/inventory/recipe-mix-stock";

type RecipeMixDb = {
  getRecipeWithLines: (id: string) => RecipeDetail | null;
  listIngredientsByIds: (ids: string[]) => IngredientRow[];
  commitRecipeMix: (
    recipe: RecipeRow,
    lines: RecipeLineRow[],
    ingredientStockUpdates: IngredientStockUpdate[],
    mixBatch: MixBatchCommit,
    outputPackage?: RecipePackageOutputTarget | null,
    preserveFormula?: boolean
  ) => void;
};

type StoredPayloadLine = {
  ingredientId?: unknown;
  name?: unknown;
  manufacturer?: unknown;
  kind?: unknown;
  pgPct?: unknown;
  vgPct?: unknown;
  nicMgPerMl?: unknown;
  density_g_ml?: unknown;
  ml?: unknown;
  grams?: unknown;
};

type StoredRecipePayload = {
  recipe?: {
    analytics?: unknown;
    steeping?: unknown;
    [key: string]: unknown;
  };
  target?: {
    nicBaseOnlyMode?: unknown;
    vpgOnlyMode?: unknown;
    selectedPgIngredientId?: unknown;
    selectedVgIngredientId?: unknown;
    selectedNicIngredientId?: unknown;
    selectedVpgIngredientId?: unknown;
    [key: string]: unknown;
  };
  lines?: StoredPayloadLine[];
  [key: string]: unknown;
};

type RecipeMixEvent = {
  mixedAt: string;
  batchMl: number;
  addToStockMl: number;
  trackedVpgMl: number;
  untrackedVpgMl: number;
  trackedPgMl: number;
  untrackedPgMl: number;
  trackedVgMl: number;
  untrackedVgMl: number;
  trackedNicMl: number;
  untrackedNicMl: number;
  selectedVpgIngredientId: string | null;
  selectedPgIngredientId: string | null;
  selectedVgIngredientId: string | null;
  selectedNicIngredientId: string | null;
};

type RecipeAnalytics = {
  mixCount: number;
  mixEvents: RecipeMixEvent[];
};

const normalizeOptionalId = (value: unknown) => {
  const normalized = String(value ?? "").trim();
  return normalized.length > 0 ? normalized : null;
};

const toNonNegative = (value: unknown, decimals = 6) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return roundTo(number, decimals);
};

const createBatchId = () => "mix:" + randomUUID();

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

const normalizeMixEvent = (value: unknown): RecipeMixEvent | null => {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Record<keyof RecipeMixEvent, unknown>>;
  const mixedAtRaw = String(row.mixedAt ?? "").trim();
  const batchMl = Number(row.batchMl);
  if (!mixedAtRaw || !Number.isFinite(Date.parse(mixedAtRaw)) || !Number.isFinite(batchMl) || batchMl <= 0) {
    return null;
  }
  return {
    mixedAt: new Date(Date.parse(mixedAtRaw)).toISOString(),
    batchMl: roundTo(batchMl, 3),
    addToStockMl: toNonNegative(row.addToStockMl, 3),
    trackedVpgMl: toNonNegative(row.trackedVpgMl, 3),
    untrackedVpgMl: toNonNegative(row.untrackedVpgMl, 3),
    trackedPgMl: toNonNegative(row.trackedPgMl, 3),
    untrackedPgMl: toNonNegative(row.untrackedPgMl, 3),
    trackedVgMl: toNonNegative(row.trackedVgMl, 3),
    untrackedVgMl: toNonNegative(row.untrackedVgMl, 3),
    trackedNicMl: toNonNegative(row.trackedNicMl, 3),
    untrackedNicMl: toNonNegative(row.untrackedNicMl, 3),
    selectedVpgIngredientId: normalizeOptionalId(row.selectedVpgIngredientId),
    selectedPgIngredientId: normalizeOptionalId(row.selectedPgIngredientId),
    selectedVgIngredientId: normalizeOptionalId(row.selectedVgIngredientId),
    selectedNicIngredientId: normalizeOptionalId(row.selectedNicIngredientId)
  };
};

const parseAnalytics = (value: unknown): RecipeAnalytics => {
  if (!value || typeof value !== "object") return { mixCount: 0, mixEvents: [] };
  const raw = value as { mixCount?: unknown; mixEvents?: unknown };
  const mixEvents = (Array.isArray(raw.mixEvents) ? raw.mixEvents : [])
    .map(normalizeMixEvent)
    .filter((entry): entry is RecipeMixEvent => entry !== null)
    .sort((left, right) => Date.parse(left.mixedAt) - Date.parse(right.mixedAt));
  const mixCountRaw = Number(raw.mixCount);
  return {
    mixCount: Math.max(Number.isFinite(mixCountRaw) ? Math.trunc(mixCountRaw) : 0, mixEvents.length),
    mixEvents
  };
};

const carrierFromComposition = (pgPct: number, vgPct: number): IngredientRow["carrier"] => {
  if (pgPct >= 99.999 && vgPct <= 0.001) return "PG";
  if (vgPct >= 99.999 && pgPct <= 0.001) return "VG";
  return "Mixed";
};

function savedDensity(snapshot?: StoredPayloadLine): number | null {
  const density = snapshot?.density_g_ml;
  if (typeof density === "number" && Number.isFinite(density) && density > 0) return density;
  const { ml, grams } = snapshot ?? {};
  if (typeof ml !== "number" || ml <= 0 || typeof grams !== "number" || grams <= 0) return null;
  const ratio = grams / ml;
  return ratio > 0 && Number.isFinite(ratio) ? ratio : null;
}

export const syntheticIngredient = (id: string, snapshot?: StoredPayloadLine): IngredientRow => {
  const pgContribution = clamp(Number(snapshot?.pgPct) || 0, 0, 100);
  const vgContribution = clamp(Number(snapshot?.vgPct) || 0, 0, 100);
  const contributionSum = pgContribution + vgContribution;
  const pgPct = contributionSum > 0 ? (pgContribution / contributionSum) * 100 : 100;
  const vgPct = contributionSum > 0 ? (vgContribution / contributionSum) * 100 : 0;
  const density =
    savedDensity(snapshot) ?? (pgPct / 100) * PG_DENSITY_G_PER_ML + (vgPct / 100) * VG_DENSITY_G_PER_ML;
  const nicStrength = Math.max(0, Number(snapshot?.nicMgPerMl) || 0);
  return {
    id,
    name: String(snapshot?.name ?? "").trim() || id,
    manufacturer: String(snapshot?.manufacturer ?? "").trim(),
    kind:
      snapshot?.kind === "Nicotine" ||
      snapshot?.kind === "PG" ||
      snapshot?.kind === "VG" ||
      snapshot?.kind === "Other"
        ? snapshot.kind
        : nicStrength > 0
          ? "Nicotine"
          : "Flavor",
    carrier: carrierFromComposition(pgPct, vgPct),
    pg_pct: pgPct,
    vg_pct: vgPct,
    nic_strength_mg_ml: nicStrength > 0 ? nicStrength : null,
    density_g_ml: density,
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
    is_active: 0,
    is_stashed: 0,
    category: null,
    categories_csv: null,
    atf_stats_json: null,
    atf_stats_updated_at: null
  };
};

const normalizedStockMl = (ingredient: IngredientRow | undefined) => {
  if (!ingredient || ingredient.stock_ml === null || ingredient.stock_ml === undefined) return null;
  const stockMl = Number(ingredient.stock_ml);
  return Number.isFinite(stockMl) && stockMl >= 0 ? roundTo(stockMl, 6) : null;
};

const componentCosts = (ingredient: IngredientRow | undefined, ml: number) => {
  const price = effectiveIngredientCostPerMl(ingredient);
  const unitCostMicros = price == null ? null : toMoneyMicros(price);
  return { unitCostMicros, totalCostMicros: multiplyMoneyMicros(unitCostMicros, toNonNegative(ml, 6)) };
};

export const createRecipeMixService = (deps: {
  db: RecipeMixDb;
  now?: () => Date;
  inventoryAutomationEnabled?: () => boolean;
}) => {
  const now = deps.now ?? (() => new Date());

  const planRecipeMix = (command: RecordRecipeMixCommand, draftDetail?: NonNullable<RecipeDetail>) => {
    const deductIngredientStock = command.deductIngredientStock !== false;
    if (!deductIngredientStock && (deps.inventoryAutomationEnabled?.() ?? true)) {
      throw new Error(encodeUserError({ code: "MIX_STOCK_REQUIRED" }));
    }
    const recipeId = String(command.recipeId ?? "").trim();
    const requestedAmountMl = roundTo(Number(command.amountMl), 6);
    if (!recipeId || !Number.isFinite(requestedAmountMl) || requestedAmountMl <= 0) {
      throw new Error("Recipe mix: invalid command.");
    }
    if (draftDetail?.recipe && draftDetail.recipe.id !== recipeId) {
      throw new Error("Recipe mix: draft recipe does not match command.");
    }
    const detail = draftDetail ?? deps.db.getRecipeWithLines(recipeId);
    if (!detail?.recipe) throw new Error("Recipe mix: recipe not found.");
    const recipe = detail.recipe;
    if (Number(recipe.is_premix ?? 0) === 1 && recipe.premix_stock_unit === "legacy-unknown") {
      throw new Error("Recipe mix: legacy premix stock requires review.");
    }
    const recipeLines = [...(detail.lines ?? [])].sort(
      (left, right) => (left.line_no ?? 0) - (right.line_no ?? 0)
    );
    const payload = parseStoredPayload(recipe.payload_json);
    const selectedIds = [
      normalizeOptionalId(payload.target?.selectedPgIngredientId),
      normalizeOptionalId(payload.target?.selectedVgIngredientId),
      normalizeOptionalId(payload.target?.selectedNicIngredientId),
      normalizeOptionalId(payload.target?.selectedVpgIngredientId)
    ];
    const ingredientIds = Array.from(
      new Set(
        [...recipeLines.map((line) => String(line.ingredient_id ?? "").trim()), ...selectedIds].filter(
          (id): id is string => typeof id === "string" && id.length > 0
        )
      )
    );
    const payloadLines = Array.isArray(payload.lines) ? payload.lines : [];
    const payloadLineById = new Map(
      payloadLines
        .map((line) => [normalizeOptionalId(line?.ingredientId), line] as const)
        .filter((entry): entry is readonly [string, StoredPayloadLine] => entry[0] !== null)
    );
    const actualIngredients = deps.db.listIngredientsByIds(ingredientIds).filter((ingredient) => {
      const expectedKind = payloadLineById.get(ingredient.id)?.kind;
      return deductIngredientStock || currentRecipeSource(ingredient, expectedKind) !== null;
    });
    const actualById = new Map(actualIngredients.map((ingredient) => [ingredient.id, ingredient]));
    const calculationIngredients: Record<string, IngredientRow> = {};
    for (const ingredientId of ingredientIds) {
      calculationIngredients[ingredientId] =
        actualById.get(ingredientId) ?? syntheticIngredient(ingredientId, payloadLineById.get(ingredientId));
    }
    const calculationLines: RecipeLine[] = recipeLines.map((line, index) => ({
      id: `recipe-mix-${index + 1}`,
      aromaId: line.ingredient_id,
      percent: clamp(Number(line.percent) || 0, 0, 100)
    }));

    let calculationBatchMl = requestedAmountMl;
    if (command.amountMode === "produced-volume" && Number(recipe.is_premix ?? 0) === 1) {
      const unitResult = calcRecipe(
        calculationIngredients,
        calculationLines,
        buildCalculationInput(recipe, payload, 1)
      );
      if (unitResult.status === "invalid" || unitResult.totals.sumMl <= 0) {
        throw new Error(`Recipe mix invalid: ${unitResult.errors.join(",")}`);
      }
      calculationBatchMl = requestedAmountMl / unitResult.totals.sumMl;
    }
    const calculation = calculateMixPreview(
      calculationIngredients,
      calculationLines,
      buildCalculationInput(recipe, payload, calculationBatchMl)
    );

    const producedBatchMl = roundTo(
      Number(recipe.is_premix ?? 0) === 1 ? calculation.totals.sumMl : calculationBatchMl,
      6
    );
    if (!Number.isFinite(producedBatchMl) || producedBatchMl <= 0) {
      throw new Error("Recipe mix: calculated output is empty.");
    }

    const selectedVpgIngredientId = normalizeOptionalId(payload.target?.selectedVpgIngredientId);
    const selectedPgIngredientId = normalizeOptionalId(payload.target?.selectedPgIngredientId);
    const selectedVgIngredientId = normalizeOptionalId(payload.target?.selectedVgIngredientId);
    const selectedNicIngredientId = normalizeOptionalId(payload.target?.selectedNicIngredientId);
    const stockRequirement = (input: {
      key: string;
      ingredientId: string | null;
      fallbackName: string;
      requiredMl: number;
      grams: number | null;
      fallbackKind: IngredientRow["kind"];
    }) => {
      const ingredient = input.ingredientId ? actualById.get(input.ingredientId) : undefined;
      const calculationIngredient = input.ingredientId
        ? calculationIngredients[input.ingredientId]
        : undefined;
      return {
        key: input.key,
        ingredientId: input.ingredientId,
        ingredientName: ingredient?.name ?? calculationIngredient?.name ?? input.fallbackName,
        manufacturer: ingredient?.manufacturer ?? calculationIngredient?.manufacturer ?? "",
        requiredMl: input.requiredMl,
        availableMl: normalizedStockMl(ingredient),
        grams: input.grams,
        kind: calculationIngredient?.kind ?? input.fallbackKind,
        ...componentCosts(ingredient, input.requiredMl)
      };
    };
    // The volume solver needs a numeric density, but a carrier estimate is not an
    // ingredient weight. Keep it out of the preview and both historical snapshots.
    const unknownDensities = new Set<string>();
    const stockRequirements = calculationLines.flatMap((line, index) => {
      const lineResult = calculation.lines[line.id];
      if (!lineResult || lineResult.ml <= 0) return [];
      if (!actualById.has(line.aromaId) && savedDensity(payloadLineById.get(line.aromaId)) === null)
        unknownDensities.add(line.aromaId);
      return [
        stockRequirement({
          key: `recipe-line:${index + 1}`,
          ingredientId: normalizeOptionalId(line.aromaId),
          fallbackName: line.aromaId,
          grams: unknownDensities.has(line.aromaId) ? null : lineResult.grams,
          fallbackKind: "Flavor",
          requiredMl: lineResult.ml
        })
      ];
    });
    stockRequirements.push(
      stockRequirement({
        key: "nicotine-base",
        ingredientId: selectedNicIngredientId,
        fallbackName: "Nicotine base",
        grams: calculation.totals.nicBaseGrams,
        fallbackKind: "Nicotine",
        requiredMl: calculation.totals.nicBaseMl
      }),
      stockRequirement({
        key: "vpg-base",
        ingredientId: selectedVpgIngredientId,
        fallbackName: "VPG base",
        grams: calculation.totals.vpgGrams,
        fallbackKind: "Other",
        requiredMl: calculation.totals.vpgMl
      }),
      stockRequirement({
        key: "pg-base",
        ingredientId: selectedPgIngredientId,
        fallbackName: "PG base",
        grams: calculation.totals.pgGrams,
        fallbackKind: "PG",
        requiredMl: calculation.totals.pgMl
      }),
      stockRequirement({
        key: "vg-base",
        ingredientId: selectedVgIngredientId,
        fallbackName: "VG base",
        grams: calculation.totals.vgGrams,
        fallbackKind: "VG",
        requiredMl: calculation.totals.vgMl
      })
    );
    const stockShortages = deductIngredientStock ? findRecipeMixStockShortages(stockRequirements) : [];
    return {
      recipe,
      recipeLines,
      recipeId,
      payload,
      calculation,
      actualIngredients,
      calculationIngredients,
      calculationLines,
      calculationBatchMl,
      producedBatchMl,
      selectedNicIngredientId,
      selectedPgIngredientId,
      selectedVgIngredientId,
      selectedVpgIngredientId,
      deductIngredientStock,
      stockRequirements,
      unknownDensities,
      stockShortages
    };
  };

  const recordPlannedMix = (
    command: RecordRecipeMixCommand,
    plan: ReturnType<typeof planRecipeMix>,
    preserveFormula: boolean
  ): RecordRecipeMixResult => {
    const {
      recipe,
      recipeLines,
      recipeId,
      payload,
      calculation,
      actualIngredients,
      calculationIngredients,
      calculationLines,
      calculationBatchMl,
      producedBatchMl,
      selectedNicIngredientId,
      selectedPgIngredientId,
      selectedVgIngredientId,
      selectedVpgIngredientId,
      deductIngredientStock,
      unknownDensities,
      stockShortages
    } = plan;
    if (calculation.status === "invalid") {
      throw new Error(`Recipe mix invalid: ${calculation.errors.join(",")}`);
    }
    if (stockShortages.length > 0) {
      throw createRecipeMixStockShortageError(stockShortages);
    }

    const availableById = new Map<string, number>();
    const initialStockById = new Map<string, number>();
    for (const ingredient of actualIngredients) {
      const normalizedStock = normalizedStockMl(ingredient);
      if (normalizedStock === null) continue;
      availableById.set(ingredient.id, normalizedStock);
      initialStockById.set(ingredient.id, normalizedStock);
    }
    const consume = (ingredientIdRaw: string | null | undefined, requiredMlRaw: number) => {
      const requiredMl = toNonNegative(requiredMlRaw, 6);
      const ingredientId = normalizeOptionalId(ingredientIdRaw);
      if (requiredMl <= 0) return { trackedMl: 0, untrackedMl: 0 };
      if (!deductIngredientStock) return { trackedMl: 0, untrackedMl: requiredMl };
      if (!ingredientId) throw new Error("Recipe mix: stock validation invariant failed.");
      const availableMl = availableById.get(ingredientId);
      if (availableMl === undefined || availableMl < requiredMl) {
        throw new Error("Recipe mix: stock validation invariant failed.");
      }
      availableById.set(ingredientId, roundTo(availableMl - requiredMl, 6));
      return {
        trackedMl: requiredMl,
        untrackedMl: 0
      };
    };

    const lineUsages: Array<{
      line: RecipeLine;
      ingredient: IngredientRow | undefined;
      amountMl: number;
      trackedMl: number;
      untrackedMl: number;
    }> = [];
    for (const line of calculationLines) {
      const lineResult = calculation.lines[line.id];
      if (!lineResult) continue;
      const usage = consume(line.aromaId, lineResult.ml);
      lineUsages.push({
        line,
        ingredient: calculationIngredients[line.aromaId],
        amountMl: lineResult.ml,
        ...usage
      });
    }
    const vpgUsage = consume(selectedVpgIngredientId, calculation.totals.vpgMl);
    const pgUsage = consume(selectedPgIngredientId, calculation.totals.pgMl);
    const vgUsage = consume(selectedVgIngredientId, calculation.totals.vgMl);
    const nicUsage = consume(selectedNicIngredientId, calculation.totals.nicBaseMl);
    const ingredientStockUpdates = Array.from(initialStockById.entries()).flatMap<IngredientStockUpdate>(
      ([ingredientId, expectedStockMl]) => {
        const availableMl = availableById.get(ingredientId);
        if (availableMl === undefined || availableMl === expectedStockMl) return [];
        return [{ ingredientId, expectedStockMl, stockMl: availableMl }];
      }
    );

    const mixedAt = now().toISOString();
    const batchId = createBatchId();
    const currency = currencyOrEuro(
      String(command.currency ?? "")
        .trim()
        .toUpperCase()
    );
    const buildComponent = (input: {
      lineNo: number;
      itemId: string | null;
      role: MixBatchComponentRow["role"];
      ingredient: IngredientRow | undefined;
      fallbackName: string;
      fallbackKind: string;
      amountMl: number;
      trackedMl: number;
      untrackedMl: number;
    }): MixBatchComponentRow | null => {
      const amountMl = toNonNegative(input.amountMl, 6);
      if (amountMl <= 0) return null;
      const { unitCostMicros, totalCostMicros } = componentCosts(
        deductIngredientStock || preserveFormula ? input.ingredient : undefined,
        amountMl
      );
      const itemName = String(input.ingredient?.name ?? input.fallbackName).trim() || input.fallbackName;
      const manufacturer = String(input.ingredient?.manufacturer ?? "").trim();
      const itemKind = String(input.ingredient?.kind ?? input.fallbackKind).trim() || input.fallbackKind;
      return {
        batch_id: batchId,
        line_no: input.lineNo,
        item_id: input.itemId,
        role: input.role,
        item_name_snapshot: itemName,
        manufacturer_snapshot: manufacturer,
        item_kind_snapshot: itemKind,
        amount_ml: amountMl,
        tracked_ml: toNonNegative(input.trackedMl, 6),
        untracked_ml: toNonNegative(input.untrackedMl, 6),
        unit_cost_micros: unitCostMicros,
        total_cost_micros: totalCostMicros,
        currency,
        cost_status: totalCostMicros !== null ? "known" : "unknown",
        component_snapshot_json: JSON.stringify({
          ingredient:
            input.ingredient && input.itemId && unknownDensities.has(input.itemId)
              ? { ...input.ingredient, density_g_ml: null }
              : (input.ingredient ?? null),
          role: input.role,
          amountMl,
          trackedMl: toNonNegative(input.trackedMl, 6),
          untrackedMl: toNonNegative(input.untrackedMl, 6)
        })
      };
    };
    const componentCandidates: Array<MixBatchComponentRow | null> = lineUsages.map((usage, index) =>
      buildComponent({
        lineNo: index + 1,
        itemId: usage.line.aromaId,
        role: "recipe-line",
        ingredient: usage.ingredient,
        fallbackName: usage.line.aromaId,
        fallbackKind: "ingredient",
        amountMl: usage.amountMl,
        trackedMl: usage.trackedMl,
        untrackedMl: usage.untrackedMl
      })
    );
    const baseComponentStart = componentCandidates.length + 1;
    componentCandidates.push(
      buildComponent({
        lineNo: baseComponentStart,
        itemId: selectedNicIngredientId,
        role: "nicotine-base",
        ingredient: selectedNicIngredientId ? calculationIngredients[selectedNicIngredientId] : undefined,
        fallbackName: "Nicotine base",
        fallbackKind: "Nicotine",
        amountMl: calculation.totals.nicBaseMl,
        trackedMl: nicUsage.trackedMl,
        untrackedMl: nicUsage.untrackedMl
      }),
      buildComponent({
        lineNo: baseComponentStart + 1,
        itemId: selectedVpgIngredientId,
        role: "vpg-base",
        ingredient: selectedVpgIngredientId ? calculationIngredients[selectedVpgIngredientId] : undefined,
        fallbackName: "VPG base",
        fallbackKind: "Other",
        amountMl: calculation.totals.vpgMl,
        trackedMl: vpgUsage.trackedMl,
        untrackedMl: vpgUsage.untrackedMl
      }),
      buildComponent({
        lineNo: baseComponentStart + 2,
        itemId: selectedPgIngredientId,
        role: "pg-base",
        ingredient: selectedPgIngredientId ? calculationIngredients[selectedPgIngredientId] : undefined,
        fallbackName: "PG base",
        fallbackKind: "PG",
        amountMl: calculation.totals.pgMl,
        trackedMl: pgUsage.trackedMl,
        untrackedMl: pgUsage.untrackedMl
      }),
      buildComponent({
        lineNo: baseComponentStart + 3,
        itemId: selectedVgIngredientId,
        role: "vg-base",
        ingredient: selectedVgIngredientId ? calculationIngredients[selectedVgIngredientId] : undefined,
        fallbackName: "VG base",
        fallbackKind: "VG",
        amountMl: calculation.totals.vgMl,
        trackedMl: vgUsage.trackedMl,
        untrackedMl: vgUsage.untrackedMl
      })
    );
    const components = componentCandidates.filter(
      (component): component is MixBatchComponentRow => component !== null
    );
    const totalCostMicros = components.reduce(
      (total, component) => total + (component.total_cost_micros ?? 0),
      0
    );
    const costComplete = components.every((component) => component.cost_status === "known");
    const currentStockMl =
      Number.isFinite(Number(recipe.premix_stock_ml)) && Number(recipe.premix_stock_ml) >= 0
        ? roundTo(Number(recipe.premix_stock_ml), 6)
        : 0;
    const addToStockMl = producedBatchMl;
    const existingAnalytics = parseAnalytics(payload.recipe?.analytics);
    const nextEvent: RecipeMixEvent = {
      mixedAt,
      batchMl: producedBatchMl,
      addToStockMl,
      trackedVpgMl: vpgUsage.trackedMl,
      untrackedVpgMl: vpgUsage.untrackedMl,
      trackedPgMl: pgUsage.trackedMl,
      untrackedPgMl: pgUsage.untrackedMl,
      trackedVgMl: vgUsage.trackedMl,
      untrackedVgMl: vgUsage.untrackedMl,
      trackedNicMl: nicUsage.trackedMl,
      untrackedNicMl: nicUsage.untrackedMl,
      selectedVpgIngredientId,
      selectedPgIngredientId,
      selectedVgIngredientId,
      selectedNicIngredientId
    };
    const analytics: RecipeAnalytics = {
      mixCount: existingAnalytics.mixCount + 1,
      mixEvents: [...existingAnalytics.mixEvents, nextEvent]
        .slice(-800)
        .sort((left, right) => Date.parse(left.mixedAt) - Date.parse(right.mixedAt))
    };
    const nextRecipePayload: StoredRecipePayload = {
      ...payload,
      recipe: {
        ...(payload.recipe ?? {}),
        steeping: undefined,
        analytics
      }
    };
    const nextRecipe: RecipeRow = {
      ...recipe,
      steep_alarm_enabled: 0,
      steep_mixed_at: null,
      premix_track_inventory: Number(recipe.is_premix) === 1 ? 1 : 0,
      premix_stock_ml: Number(recipe.is_premix) === 1 ? roundTo(currentStockMl + addToStockMl, 6) : 0,
      premix_stock_unit: "physical-ml",
      payload_json: JSON.stringify(nextRecipePayload)
    };
    const missingWeights = [...unknownDensities].map((id) => calculationIngredients[id]!);
    const mixBatch: MixBatchCommit = {
      batch: {
        id: batchId,
        recipe_id: recipeId,
        recipe_name_snapshot: recipe.name,
        recipe_kind_snapshot: Number(recipe.is_premix ?? 0) === 1 ? "premix" : "recipe",
        calculation_basis_ml: calculationBatchMl,
        produced_ml: producedBatchMl,
        added_to_stock_ml: addToStockMl,
        total_cost_micros: totalCostMicros,
        currency,
        cost_complete: costComplete ? 1 : 0,
        legacy_data: 0,
        mixed_at: mixedAt,
        recipe_snapshot_json: JSON.stringify({
          recipe,
          lines: recipeLines,
          startSteeping: Number(recipe.is_premix) !== 1 && command.startSteeping,
          deductIngredientStock,
          actual: {
            nicMgMl: calculation.totals.nicAchievedMgPerMl,
            pgPct: (calculateMixCarrierTotals(calculation, calculationBatchMl).pgMl / producedBatchMl) * 100,
            vgPct: (calculateMixCarrierTotals(calculation, calculationBatchMl).vgMl / producedBatchMl) * 100
          },
          calculation: {
            input: buildCalculationInput(recipe, payload, calculationBatchMl),
            totals: {
              ...calculation.totals,
              ...(missingWeights.length && { sumGrams: null }),
              ...(missingWeights.some((row) => row.kind === "Flavor") && { flavorGrams: null }),
              ...(missingWeights.some((row) => (row.nic_strength_mg_ml ?? 0) > 0) && {
                nicFromLinesGrams: null,
                nicTotalGrams: null
              })
            }
          }
        })
      },
      components
    };
    deps.db.commitRecipeMix(
      nextRecipe,
      recipeLines,
      ingredientStockUpdates,
      mixBatch,
      command.outputPackage,
      preserveFormula
    );
    const recipeRevision = deps.db.getRecipeWithLines(recipeId)?.recipe.row_revision;
    return {
      ...(recipeRevision === undefined ? {} : { recipeRevision }),
      recipeId,
      mixedAt,
      calculationBatchMl,
      producedBatchMl,
      addToStockMl,
      ingredientStockUpdates,
      batchId,
      totalCostMicros,
      currency,
      costComplete
    };
  };

  const recordRecipeMix = (command: RecordRecipeMixCommand, draftDetail?: NonNullable<RecipeDetail>) =>
    recordPlannedMix(command, planRecipeMix(command, draftDetail), false);

  return { recordRecipeMix, planRecipeMix, recordPlannedMix };
};
