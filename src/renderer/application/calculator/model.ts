import {
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
import type { IngredientRow, RecipeDetail, RecipeRow } from "../../../shared/types";
import { catalogEntryId } from "../../../shared/application/catalog-contract";
import {
  indexOwnedPlannedFlavors,
  readPlannedFlavor,
  type PlannedFlavor
} from "../../../shared/application/planned-flavor";
import {
  calculateMixCarrierTotals,
  PG_DENSITY_G_PER_ML,
  type CalcResult,
  type MixIngredient,
  type RecipeInput,
  type RecipeLine
} from "../../../shared/domain/mixing/calculate-mix";
import { calculateMixPreview } from "../../../shared/domain/mixing/mix-preview";
import { findRecipeMixStockShortages } from "../../../shared/domain/inventory/recipe-mix-stock";
import { defaultNicotineSolutionDensity } from "../../../shared/domain/mixing/ingredient-density";
import { purchasedRecipeIngredients } from "./recipe-ingredients";
import { recipeDetails } from "./recipe-details";
import { ingredientLabel } from "./manufacturer";

export type CalculatorLine = RecipeLine & { kind: IngredientRow["kind"]; planned?: PlannedFlavor };
export type CalculatorDraft = {
  source: RecipeRow | null;
  name: string;
  rating: number;
  steepDays: number;
  tags: string;
  notes: string;
  categories: string[];
  input: RecipeInput;
  lines: CalculatorLine[];
  startSteeping: boolean;
  showVpg: boolean;
};
export const emptyCalculatorLine = (): CalculatorLine => ({
  id: crypto.randomUUID(),
  aromaId: "",
  percent: 0,
  kind: "Flavor"
});
export const newCalculatorDraft = (
  defaults: CalculatorDefaults = defaultCalculatorDefaults(),
  lines = [emptyCalculatorLine(), emptyCalculatorLine()]
): CalculatorDraft => ({
  source: null,
  name: "",
  rating: 0,
  steepDays: defaults.defaultSteepDays,
  tags: "",
  notes: "",
  categories: [],
  input: {
    totalMl: defaults.defaultRecipeTotalMl,
    targetNicMgPerMl: defaults.defaultTargetNic,
    targetPgPct: defaults.defaultTargetPg,
    targetVgPct: defaults.defaultTargetVg,
    nicBaseStrength: defaults.defaultNicBaseStrength,
    nicBaseCarrier: defaults.defaultNicPg === 100 ? "PG" : defaults.defaultNicVg === 100 ? "VG" : "Mixed",
    nicBaseDensity: defaultNicotineSolutionDensity(defaults),
    nicPgPct: defaults.defaultNicPg,
    nicVgPct: defaults.defaultNicVg,
    pgDensity: defaults.densityPg,
    vgDensity: defaults.densityVg,
    precedence: "PG",
    isPreMix: false,
    allowNicInPreMix: false,
    nicBaseOnlyMode: false,
    vpgOnlyMode: false,
    addToPremixStock: false
  },
  lines,
  startSteeping: false,
  showVpg: false
});
const payloadOf = (recipe: RecipeRow | null): Record<string, unknown> => {
  try {
    return JSON.parse(recipe?.payload_json ?? "{}");
  } catch {
    return {};
  }
};
// The catalogue provides no measured density. Match the default PG carrier used on purchase.
const catalogComposition: MixIngredient = {
  kind: "Flavor",
  carrier: "PG",
  pg_pct: 100,
  vg_pct: 0,
  density_g_ml: PG_DENSITY_G_PER_ML,
  nic_strength_mg_ml: null
};
export const calculationFor = (
  { input, lines }: Pick<CalculatorDraft, "input" | "lines">,
  ingredients: readonly IngredientRow[]
): CalcResult => {
  const byId: Record<string, MixIngredient> = Object.fromEntries(
    ingredients.map((ingredient) => [ingredient.id, ingredient])
  );
  const active = input.isPreMix ? lines.filter((line) => line.kind === "Flavor") : lines;
  for (const line of active) {
    if (line.planned) byId[catalogEntryId(line.planned)] = catalogComposition;
  }
  return calculateMixPreview(byId, active, input);
};

// Keep the draft selection available if the strength is raised again.
function activeNicotineId(input: RecipeInput, byId: ReadonlyMap<string, IngredientRow>) {
  const id = input.selectedNicIngredientId;
  return id && !input.nicBaseOnlyMode && input.targetNicMgPerMl === 0 && !byId.has(id) ? undefined : id;
}

export type CalculationRow = {
  id: string;
  planned?: PlannedFlavor;
  kind: IngredientRow["kind"];
  ingredientId: string;
  name: string;
  percent: number;
  ml: number;
  grams: number;
  pg: number;
  vg: number;
  nicotine: number;
  aroma: number;
  base?: "nic" | "vpg" | "pg" | "vg";
};
export const calculationRows = (
  draft: Pick<CalculatorDraft, "input" | "lines" | "showVpg"> & { source?: RecipeRow | null },
  ingredients: readonly IngredientRow[],
  result = calculationFor(draft, ingredients)
): CalculationRow[] => {
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const percent = (volume: number) => (draft.input.totalMl > 0 ? (volume / draft.input.totalMl) * 100 : 0);
  const base = (
    id: NonNullable<CalculationRow["base"]>,
    kind: IngredientRow["kind"],
    ingredientId: string | undefined,
    ml: number,
    grams: number,
    pg: number,
    vg: number,
    nicotine = 0
  ): CalculationRow => ({
    id,
    base: id,
    kind,
    ingredientId: ingredientId ?? "",
    name: byId.get(ingredientId ?? "")?.name ?? "",
    percent: percent(ml),
    ml,
    grams,
    pg,
    vg,
    nicotine,
    aroma: 0
  });
  const totals = result.totals;
  const rows: CalculationRow[] = [];
  if (!draft.input.isPreMix || draft.input.allowNicInPreMix)
    rows.push(
      base(
        "nic",
        "Nicotine",
        activeNicotineId(draft.input, byId),
        totals.nicBaseMl,
        totals.nicBaseGrams,
        (percent(totals.nicBaseMl) * totals.nicPgPctUsed) / 100,
        (percent(totals.nicBaseMl) * totals.nicVgPctUsed) / 100,
        draft.input.totalMl > 0 ? totals.nicFromNicBaseMg / draft.input.totalMl : 0
      )
    );
  if (!draft.input.isPreMix && !draft.input.nicBaseOnlyMode) {
    if (draft.showVpg || draft.input.vpgOnlyMode || draft.input.selectedVpgIngredientId?.trim())
      rows.push(
        base(
          "vpg",
          "Other",
          draft.input.selectedVpgIngredientId,
          totals.vpgMl,
          totals.vpgGrams,
          percent(totals.vpgPgMl),
          percent(totals.vpgVgMl)
        )
      );
    if (!draft.input.vpgOnlyMode)
      rows.push(
        base(
          "pg",
          "PG",
          draft.input.selectedPgIngredientId,
          totals.pgMl,
          totals.pgGrams,
          percent(totals.pgMl),
          0
        ),
        base(
          "vg",
          "VG",
          draft.input.selectedVgIngredientId,
          totals.vgMl,
          totals.vgGrams,
          0,
          percent(totals.vgMl)
        )
      );
  }
  let savedNames: Map<string, string> | undefined;
  for (const line of draft.lines) {
    if (draft.input.isPreMix && line.kind !== "Flavor") continue;
    const ingredient = line.planned ? undefined : byId.get(line.aromaId);
    if (!line.planned && !ingredient && line.aromaId && draft.source && !savedNames) {
      const saved = recipeDetails({ recipe: draft.source, lines: [] }, []);
      savedNames = new Map(
        saved.rows
          .filter((row) => row.name && row.name !== row.ingredientId)
          .map((row) => [row.ingredientId, ingredientLabel(row)])
      );
    }
    const amount = result.lines[line.id];
    rows.push({
      id: line.id,
      ingredientId: line.aromaId,
      planned: line.planned,
      name: line.planned?.name ?? ingredient?.name ?? savedNames?.get(line.aromaId) ?? "",
      kind: ingredient?.kind ?? line.kind,
      percent: line.percent,
      ml: amount?.ml ?? 0,
      grams: amount?.grams ?? 0,
      pg: amount?.pgPct ?? 0,
      vg: amount?.vgPct ?? 0,
      nicotine: amount?.nicMgPerMl ?? 0,
      aroma: line.planned || ingredient?.kind === "Flavor" ? line.percent : 0
    });
  }
  return rows;
};
export const calculationShortages = (
  draft: CalculatorDraft,
  ingredients: readonly IngredientRow[],
  rows = calculationRows(draft, ingredients)
) => {
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  return findRecipeMixStockShortages(
    rows.map((row) => {
      const ingredient = byId.get(row.ingredientId);
      return {
        key: row.id,
        ingredientId: row.ingredientId || null,
        ingredientName: row.name,
        manufacturer: ingredient?.manufacturer ?? "",
        requiredMl: row.ml,
        availableMl: ingredient?.stock_ml ?? null
      };
    })
  );
};
export const actualCarrier = (
  draft: CalculatorDraft,
  ingredients: readonly IngredientRow[],
  result = calculationFor(draft, ingredients)
) => {
  const carrier = calculateMixCarrierTotals(result, draft.input.totalMl);
  const volume = result.totals.sumMl;
  return {
    pg: volume > 0 ? (carrier.pgMl / volume) * 100 : 0,
    vg: volume > 0 ? (carrier.vgMl / volume) * 100 : 0
  };
};
export const draftFromRecipe = (
  detail: NonNullable<RecipeDetail>,
  ingredients: readonly IngredientRow[]
): CalculatorDraft => {
  const recipe = detail.recipe;
  const payload = payloadOf(recipe);
  const purchased = purchasedRecipeIngredients(detail, ingredients);
  const plans = new Map<string, PlannedFlavor>();
  for (const stored of Array.isArray(payload.lines) ? payload.lines : []) {
    const plan = readPlannedFlavor(stored);
    if (plan) plans.set(catalogEntryId(plan), plan);
  }
  const resolvePlan = plans.size ? indexOwnedPlannedFlavors(ingredients) : undefined;
  const target = (payload.target ?? {}) as Record<string, unknown>;
  const density = (key: string) =>
    typeof target[key] === "number" && Number.isFinite(target[key]) && target[key] > 0
      ? target[key]
      : undefined;
  const selected = (key: string) => (typeof target[key] === "string" ? (target[key] as string) : undefined);
  return {
    source: recipe,
    name: recipe.name,
    rating: recipe.rating,
    steepDays: recipe.steep_days ?? 0,
    tags: recipe.tags_csv ?? "",
    notes: recipe.notes ?? "",
    categories: recipe.categories_csv?.split(",").filter(Boolean) ?? [],
    input: {
      pgDensity: density("pgDensity"),
      vgDensity: density("vgDensity"),
      totalMl: recipe.target_ml,
      targetNicMgPerMl: recipe.target_nic_mg_ml,
      targetPgPct: recipe.target_pg_pct,
      targetVgPct: recipe.target_vg_pct,
      nicBaseStrength: recipe.nic_base_strength,
      nicBaseCarrier: recipe.nic_base_carrier,
      nicBaseDensity: recipe.nic_base_density,
      nicPgPct: recipe.nic_pg_pct,
      nicVgPct: recipe.nic_vg_pct,
      precedence: recipe.precedence,
      isPreMix: recipe.is_premix === 1,
      allowNicInPreMix: recipe.allow_nic_premix === 1,
      nicBaseOnlyMode: target.nicBaseOnlyMode === true,
      vpgOnlyMode: target.nicBaseOnlyMode !== true && target.vpgOnlyMode === true,
      selectedNicIngredientId: selected("selectedNicIngredientId"),
      selectedVpgIngredientId: selected("selectedVpgIngredientId"),
      selectedPgIngredientId: selected("selectedPgIngredientId"),
      selectedVgIngredientId: selected("selectedVgIngredientId"),
      addToPremixStock: false
    },
    lines: detail.lines.map((line) => {
      const plan = plans.get(line.ingredient_id);
      const ownedId = plan ? resolvePlan?.(plan)?.id : purchased.get(line.ingredient_id);
      return {
        id: crypto.randomUUID(),
        aromaId: ownedId ?? line.ingredient_id,
        percent: line.percent,
        kind: plan
          ? "Flavor"
          : (ingredients.find((ingredient) => ingredient.id === line.ingredient_id)?.kind ?? "Flavor"),
        ...(plan && !ownedId ? { planned: plan } : {})
      };
    }),
    startSteeping: false,
    showVpg: Boolean(selected("selectedVpgIngredientId"))
  };
};
export const recipeFromDraft = (
  draft: CalculatorDraft,
  ingredients: readonly IngredientRow[],
  newId: string
): NonNullable<RecipeDetail> => {
  const source = draft.source;
  const sameName =
    source?.name.trim().normalize("NFC").toLocaleLowerCase("en-US") ===
    draft.name.trim().normalize("NFC").toLocaleLowerCase("en-US");
  const keep =
    source && sameName && Boolean(source.is_premix) === Boolean(draft.input.isPreMix) ? source : null;
  const id = keep?.id ?? newId;
  const result = calculationFor(draft, ingredients);
  const input = draft.input;
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const activeLines = draft.lines.filter(
    (line) => line.aromaId && (!input.isPreMix || line.kind === "Flavor")
  );
  const previous = payloadOf(keep);
  const recipe: RecipeRow = {
    ...(keep ?? {}),
    id,
    row_revision: keep?.row_revision,
    name: draft.name.trim(),
    target_ml: input.totalMl,
    target_nic_mg_ml: input.targetNicMgPerMl,
    target_pg_pct: input.targetPgPct,
    target_vg_pct: input.targetVgPct,
    nic_base_strength: result.totals.nicBaseStrengthUsed,
    nic_pg_pct: result.totals.nicPgPctUsed,
    nic_vg_pct: result.totals.nicVgPctUsed,
    nic_base_carrier: input.nicBaseCarrier,
    nic_base_density: input.nicBaseDensity,
    precedence: input.precedence ?? "PG",
    is_premix: input.isPreMix ? 1 : 0,
    allow_nic_premix: input.allowNicInPreMix ? 1 : 0,
    rating: draft.rating,
    steep_days: draft.steepDays,
    steep_alarm_enabled: 0,
    steep_mixed_at: null,
    tags_csv: draft.tags || null,
    categories_csv: draft.categories.join(",") || null,
    notes: draft.notes || null,
    premix_stock_ml: keep?.premix_stock_ml ?? 0,
    premix_track_inventory: keep?.premix_track_inventory ?? 0,
    premix_stock_unit: keep?.premix_stock_unit ?? "physical-ml",
    updated_at: keep?.updated_at ?? null,
    payload_json: JSON.stringify({
      ...previous,
      target: { ...input, selectedNicIngredientId: activeNicotineId(input, byId), addToPremixStock: false },
      recipe: {
        ...((previous.recipe as object) ?? {}),
        id,
        name: draft.name.trim(),
        isPreMix: Boolean(input.isPreMix),
        rating: draft.rating,
        steepDays: draft.steepDays,
        notes: draft.notes || null,
        categories: draft.categories,
        steeping: null
      },
      lines: activeLines.map((line) => {
        if (line.planned)
          return {
            ingredientId: line.aromaId,
            percent: line.percent,
            name: line.planned.name,
            manufacturer: line.planned.manufacturer,
            catalogRevision: line.planned.revision,
            kind: catalogComposition.kind,
            pgPct: catalogComposition.pg_pct,
            vgPct: catalogComposition.vg_pct,
            nicMgPerMl: 0
          };
        const ingredient = byId.get(line.aromaId);
        return {
          ingredientId: line.aromaId,
          percent: line.percent,
          name: ingredient?.name ?? line.aromaId,
          manufacturer: ingredient?.manufacturer ?? "",
          kind: ingredient?.kind ?? line.kind,
          pgPct: ingredient?.pg_pct,
          vgPct: ingredient?.vg_pct,
          nicMgPerMl: ingredient?.nic_strength_mg_ml ?? 0
        };
      })
    })
  };
  return {
    recipe,
    lines: activeLines.map((line, index) => ({
      recipe_id: id,
      line_no: index + 1,
      ingredient_id: line.aromaId,
      percent: line.percent
    }))
  };
};
