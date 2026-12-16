import { currentRecipeSource } from "../../../shared/ingredient-composition";
import {
  calcRecipe,
  PG_DENSITY_G_PER_ML,
  VG_DENSITY_G_PER_ML,
  type RecipeInput,
  type RecipeLine
} from "../../../shared/domain/mixing/calculate-mix";
import type { IngredientRow as Ingredient, IngredientKind, RecipeRow as Recipe } from "../../../shared/types";
import { clamp, roundTo } from "../../../shared/utils/math";
import { calculationCost } from "./cost";
import { calculationRows } from "./model";
import { fromMoneyMicros } from "../../../shared/domain/money/fixed-point";
import { storedRecipeJsonSchema } from "../../../shared/contracts/stored-recipe-payload";
const inferCarrier = (pgPct: number, vgPct: number) =>
  pgPct >= 99.999 ? "PG" : vgPct >= 99.999 ? "VG" : "Mixed";

type ParsedPayloadLine = {
  ingredientId: string;
  name: string;
  manufacturer: string;
  percent: number;
  kind: IngredientKind;
  hasSavedKind: boolean;
  pgPct: number;
  vgPct: number;
  nicStrengthMgMl: number;
};

type ParsedPayloadTarget = {
  nicBaseOnlyMode: boolean;
  vpgOnlyMode: boolean;
  selectedPgIngredientId: string | null;
  selectedVgIngredientId: string | null;
  selectedNicIngredientId: string | null;
  selectedVpgIngredientId: string | null;
};

type ParsedPayload = {
  target: ParsedPayloadTarget;
  lines: ParsedPayloadLine[];
};

const normalizeOptionalIngredientId = (value: unknown): string | null => {
  const normalized = String(value ?? "").trim();
  return normalized.length > 0 ? normalized : null;
};

const normalizeKind = (value: unknown): IngredientKind => {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  if (normalized === "nicotine") return "Nicotine";
  if (normalized === "pg") return "PG";
  if (normalized === "vg") return "VG";
  if (normalized === "other" || normalized === "vpg") return "Other";
  return "Flavor";
};

const normalizePgVgPair = (pgRaw: unknown, vgRaw: unknown, fallbackPg = 100, fallbackVg = 0) => {
  const fallbackPgClamped = clamp(Number(fallbackPg), 0, 100);
  const fallbackVgClamped = clamp(Number(fallbackVg), 0, 100);
  const fallbackSum = fallbackPgClamped + fallbackVgClamped;
  if (fallbackSum <= 0) {
    return { pg: 50, vg: 50 };
  }
  const fallbackPgNorm = roundTo((fallbackPgClamped / fallbackSum) * 100, 3);

  const pg = Number(pgRaw);
  const vg = Number(vgRaw);
  if (!Number.isFinite(pg) || !Number.isFinite(vg)) {
    return { pg: fallbackPgNorm, vg: roundTo(100 - fallbackPgNorm, 3) };
  }

  const pgClamped = clamp(pg, 0, 100);
  const vgClamped = clamp(vg, 0, 100);
  const sum = pgClamped + vgClamped;
  if (sum <= 0) {
    return { pg: fallbackPgNorm, vg: roundTo(100 - fallbackPgNorm, 3) };
  }
  const pgNorm = roundTo((pgClamped / sum) * 100, 3);
  return { pg: pgNorm, vg: roundTo(100 - pgNorm, 3) };
};

const parseRecipePayloadForCost = (payloadJson: string | null | undefined): ParsedPayload => {
  const empty: ParsedPayload = {
    target: {
      nicBaseOnlyMode: false,
      vpgOnlyMode: false,
      selectedPgIngredientId: null,
      selectedVgIngredientId: null,
      selectedNicIngredientId: null,
      selectedVpgIngredientId: null
    },
    lines: []
  };

  const raw = String(payloadJson ?? "").trim();
  if (!raw) return empty;

  try {
    const parsed = JSON.parse(raw) as {
      target?: {
        nicBaseOnlyMode?: unknown;
        vpgOnlyMode?: unknown;
        selectedPgIngredientId?: unknown;
        selectedVgIngredientId?: unknown;
        selectedNicIngredientId?: unknown;
        selectedVpgIngredientId?: unknown;
      };
      lines?: Array<{
        ingredientId?: unknown;
        name?: unknown;
        manufacturer?: unknown;
        percent?: unknown;
        kind?: unknown;
        pgPct?: unknown;
        vgPct?: unknown;
        nicMgPerMl?: unknown;
      }>;
    };

    const target = parsed?.target;
    const normalizedTarget: ParsedPayloadTarget = {
      nicBaseOnlyMode: target?.nicBaseOnlyMode === true,
      vpgOnlyMode: target?.vpgOnlyMode === true,
      selectedPgIngredientId: normalizeOptionalIngredientId(target?.selectedPgIngredientId),
      selectedVgIngredientId: normalizeOptionalIngredientId(target?.selectedVgIngredientId),
      selectedNicIngredientId: normalizeOptionalIngredientId(target?.selectedNicIngredientId),
      selectedVpgIngredientId: normalizeOptionalIngredientId(target?.selectedVpgIngredientId)
    };

    const normalizedLines: ParsedPayloadLine[] = Array.isArray(parsed?.lines)
      ? parsed.lines.reduce<ParsedPayloadLine[]>((acc, lineRaw) => {
          const ingredientId = normalizeOptionalIngredientId(lineRaw?.ingredientId);
          if (!ingredientId) return acc;

          const kind = normalizeKind(lineRaw?.kind);
          const fallbackPair =
            kind === "VG" ? { pg: 0, vg: 100 } : kind === "PG" ? { pg: 100, vg: 0 } : { pg: 100, vg: 0 };
          const pair = normalizePgVgPair(lineRaw?.pgPct, lineRaw?.vgPct, fallbackPair.pg, fallbackPair.vg);
          const percent = clamp(Number(lineRaw?.percent ?? 0), 0, 100);
          const nicStrength = Math.max(0, Number(lineRaw?.nicMgPerMl ?? 0));

          acc.push({
            ingredientId,
            name: String(lineRaw?.name ?? "").trim(),
            manufacturer: String(lineRaw?.manufacturer ?? "").trim(),
            percent,
            kind,
            hasSavedKind: typeof lineRaw?.kind === "string" && lineRaw.kind.trim() !== "",
            pgPct: pair.pg,
            vgPct: pair.vg,
            nicStrengthMgMl: Number.isFinite(nicStrength) ? nicStrength : 0
          });
          return acc;
        }, [])
      : [];

    return {
      target: normalizedTarget,
      lines: normalizedLines
    };
  } catch {
    return empty;
  }
};

const buildRecipeInputForCost = (recipe: Recipe, parsedPayload: ParsedPayload): RecipeInput => {
  const rowNicPg = Number.isFinite(Number(recipe.nic_pg_pct)) ? clamp(Number(recipe.nic_pg_pct), 0, 100) : 50;
  const rowNicVg = Number.isFinite(Number(recipe.nic_vg_pct)) ? clamp(Number(recipe.nic_vg_pct), 0, 100) : 50;
  const nicBaseDensity =
    Number.isFinite(Number(recipe.nic_base_density)) && Number(recipe.nic_base_density) > 0
      ? Number(recipe.nic_base_density)
      : (rowNicPg / 100) * PG_DENSITY_G_PER_ML + (rowNicVg / 100) * VG_DENSITY_G_PER_ML;

  return {
    totalMl: Math.max(0, Number(recipe.target_ml) || 0),
    targetNicMgPerMl: Math.max(0, Number(recipe.target_nic_mg_ml) || 0),
    targetPgPct: clamp(Number(recipe.target_pg_pct) || 0, 0, 100),
    targetVgPct: clamp(Number(recipe.target_vg_pct) || 0, 0, 100),
    nicBaseOnlyMode: parsedPayload.target.nicBaseOnlyMode,
    vpgOnlyMode: parsedPayload.target.vpgOnlyMode,
    nicBaseStrength: Math.max(0, Number(recipe.nic_base_strength) || 0),
    nicBaseCarrier: recipe.nic_base_carrier,
    nicBaseDensity,
    nicPgPct: rowNicPg,
    nicVgPct: rowNicVg,
    precedence: recipe.precedence === "VG" ? "VG" : "PG",
    isPreMix: Number(recipe.is_premix ?? 0) === 1,
    allowNicInPreMix: Number(recipe.allow_nic_premix ?? 0) === 1,
    selectedPgIngredientId: parsedPayload.target.selectedPgIngredientId ?? "",
    selectedVgIngredientId: parsedPayload.target.selectedVgIngredientId ?? "",
    selectedNicIngredientId: parsedPayload.target.selectedNicIngredientId ?? "",
    selectedVpgIngredientId: parsedPayload.target.selectedVpgIngredientId ?? ""
  };
};

const buildGhostIngredient = (line: ParsedPayloadLine): Ingredient => {
  const carrier = inferCarrier(line.pgPct, line.vgPct);
  const density = (line.pgPct / 100) * PG_DENSITY_G_PER_ML + (line.vgPct / 100) * VG_DENSITY_G_PER_ML;
  return {
    id: line.ingredientId,
    name: line.name || line.kind,
    manufacturer: line.manufacturer || "Unknown",
    kind: line.kind,
    carrier,
    pg_pct: line.pgPct,
    vg_pct: line.vgPct,
    nic_strength_mg_ml: line.nicStrengthMgMl > 0 ? line.nicStrengthMgMl : null,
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
    is_active: 1,
    is_stashed: 0,
    category: null,
    categories_csv: null,
    atf_stats_json: null,
    atf_stats_updated_at: null
  };
};

export const recipeCostIngredientIds = (payloadJson: Recipe["payload_json"]): string[] => {
  const payload = parseRecipePayloadForCost(payloadJson);
  return Array.from(
    new Set(
      [
        ...payload.lines.map((line) => line.ingredientId),
        payload.target.selectedPgIngredientId,
        payload.target.selectedVgIngredientId,
        payload.target.selectedNicIngredientId,
        payload.target.selectedVpgIngredientId
      ].filter((id): id is string => id !== null)
    )
  );
};

export const computeRecipeBatchCost = (recipe: Recipe, stashById: Record<string, Ingredient>) => {
  const parsedPayload = parseRecipePayloadForCost(recipe.payload_json);
  const calcLines: RecipeLine[] = parsedPayload.lines.map((line, index) => ({
    id: `${recipe.id}:cost:${index + 1}`,
    aromaId: line.ingredientId,
    percent: line.percent
  }));

  const calcIngredients: Record<string, Ingredient> = {};
  for (const line of parsedPayload.lines) {
    calcIngredients[line.ingredientId] =
      currentRecipeSource(stashById[line.ingredientId], line.hasSavedKind ? line.kind : null) ??
      buildGhostIngredient(line);
  }

  const selectedIds = [
    [parsedPayload.target.selectedPgIngredientId, "PG"],
    [parsedPayload.target.selectedVgIngredientId, "VG"],
    [parsedPayload.target.selectedNicIngredientId, "Nicotine"],
    [parsedPayload.target.selectedVpgIngredientId, "Other"]
  ] as const;
  for (const [selectedId, kind] of selectedIds) {
    if (!selectedId) continue;
    const ingredient = stashById[selectedId];
    if (ingredient?.kind === kind && !calcIngredients[selectedId]) calcIngredients[selectedId] = ingredient;
  }

  const input = buildRecipeInputForCost(recipe, parsedPayload);
  const result = calcRecipe(calcIngredients, calcLines, input);

  const rows = calculationRows(
    {
      input,
      showVpg: Boolean(input.selectedVpgIngredientId),
      lines: calcLines.map((line) => ({ ...line, kind: calcIngredients[line.aromaId]?.kind ?? "Flavor" }))
    },
    Object.values(calcIngredients),
    result
  );
  const estimate = calculationCost(rows, Object.values(calcIngredients));
  const validPayload = Boolean(
    recipe.payload_json && storedRecipeJsonSchema.safeParse(recipe.payload_json).success
  );
  if (!validPayload) {
    estimate.totalMicros = 0;
    estimate.knownRows = 0;
    estimate.missingRows = Math.max(1, estimate.missingRows);
    estimate.complete = false;
  }
  return {
    total: fromMoneyMicros(estimate.totalMicros) ?? 0,
    estimate
  };
};
export type RecipeBatchCost = ReturnType<typeof computeRecipeBatchCost>;
