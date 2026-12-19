import { describe, expect, it } from "vitest";
import type { IngredientRow } from "../../types";
import { calcRecipe, PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "./calculate-mix";

const ingredient = (id: string, overrides: Partial<IngredientRow> = {}): IngredientRow => ({
  id,
  name: id,
  manufacturer: "TEST",
  kind: "Flavor",
  carrier: "PG",
  pg_pct: 100,
  vg_pct: 0,
  nic_strength_mg_ml: null,
  density_g_ml: PG_DENSITY_G_PER_ML,
  user_single_pct: null,
  user_recommended_pct: null,
  user_max_pct: null,
  steep_days: null,
  vendor: null,
  purchase_date: null,
  purchase_cost: null,
  purchase_volume_ml: null,
  cost_per_ml: null,
  stock_ml: null,
  low_stock_threshold_ml: null,
  url: null,
  notes: null,
  rating: 0,
  is_active: 1,
  is_stashed: 1,
  category: null,
  categories_csv: null,
  atf_stats_json: null,
  atf_stats_updated_at: null,
  ...overrides,
  steep_days_max: overrides.steep_days_max ?? null,
  shop_url: overrides.shop_url ?? null
});

const expectNumericFieldsCloseTo = (actual: object, expected: Record<string, number>) => {
  const actualValues = actual as Record<string, number>;
  for (const [key, expectedValue] of Object.entries(expected)) {
    expect(actualValues[key], key).toBeCloseTo(expectedValue, 8);
  }
};

const requireLine = (result: ReturnType<typeof calcRecipe>, lineId: string) => {
  const line = result.lines[lineId];
  expect(line, `missing calculation result for ${lineId}`).toBeDefined();
  if (!line) throw new Error(`Missing calculation result for ${lineId}`);
  return line;
};

describe("calcRecipe golden recipes", () => {
  it.each(["removed", "", "constructor"])("does not replace an unresolved dose (%s) with base", (aromaId) => {
    const calculate = (percent: number) =>
      calcRecipe({}, [{ id: "line", aromaId, percent }], {
        totalMl: 100,
        targetNicMgPerMl: 0,
        targetPgPct: 50,
        targetVgPct: 50,
        nicBaseStrength: 20,
        nicBaseCarrier: "PG",
        nicBaseDensity: PG_DENSITY_G_PER_ML
      });
    expect(calculate(5)).toMatchObject({
      status: "invalid",
      errors: ["ui.warnings.ingredientMissing"],
      totals: { sumMl: 0, pgMl: 0, vgMl: 0 }
    });
    expect(calculate(0)).toMatchObject({ status: "valid", totals: { sumMl: 100 } });
  });

  it.each([0.001, 0.01, 0.1, 1, 100, 10000])("rejects the same relative overfill at %s ml", (totalMl) => {
    const result = calcRecipe(
      { first: ingredient("first"), second: ingredient("second") },
      [
        { id: "first", aromaId: "first", percent: 60 },
        { id: "second", aromaId: "second", percent: 60 }
      ],
      {
        totalMl,
        targetNicMgPerMl: 0,
        targetPgPct: 100,
        targetVgPct: 0,
        nicBaseStrength: 20,
        nicBaseCarrier: "PG",
        nicBaseDensity: PG_DENSITY_G_PER_ML
      }
    );
    expect(result.status).toBe("invalid");
    expect(result.errors).toContain("ui.warnings.volumeExceeded");
  });

  it.each([0.001, 0.1, 100])("rejects nicotine above a zero target even in a %s ml batch", (totalMl) => {
    const result = calcRecipe(
      { shot: ingredient("shot", { kind: "Nicotine", nic_strength_mg_ml: 1 }) },
      [{ id: "shot", aromaId: "shot", percent: 20 }],
      {
        totalMl,
        targetNicMgPerMl: 0,
        targetPgPct: 100,
        targetVgPct: 0,
        nicBaseStrength: 20,
        nicBaseCarrier: "PG",
        nicBaseDensity: PG_DENSITY_G_PER_ML
      }
    );
    expect(result.status).toBe("invalid");
    expect(result.errors).toContain("ui.warnings.nicExceeded");
  });

  it("matches the canonical 100 ml all-day recipe", () => {
    const ingredients = {
      strawberry: ingredient("strawberry"),
      cream: ingredient("cream", {
        carrier: "VG",
        pg_pct: 0,
        vg_pct: 100,
        density_g_ml: VG_DENSITY_G_PER_ML
      }),
      nicotine: ingredient("nicotine", {
        kind: "Nicotine",
        carrier: "Mixed",
        pg_pct: 50,
        vg_pct: 50,
        nic_strength_mg_ml: 20,
        density_g_ml: 1.15
      })
    };

    const result = calcRecipe(
      ingredients,
      [
        { id: "strawberry-line", aromaId: "strawberry", percent: 7 },
        { id: "cream-line", aromaId: "cream", percent: 3 }
      ],
      {
        totalMl: 100,
        targetNicMgPerMl: 3,
        targetPgPct: 30,
        targetVgPct: 70,
        nicBaseStrength: 20,
        nicBaseCarrier: "Mixed",
        nicBaseDensity: 1.15,
        selectedNicIngredientId: "nicotine"
      }
    );

    expect(result.status).toBe("valid");
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expectNumericFieldsCloseTo(result.totals, {
      flavorPct: 10,
      flavorMl: 10,
      flavorGrams: 11.06,
      nicBaseMl: 15,
      nicBaseGrams: 17.25,
      nicFromLinesMl: 0,
      nicFromLinesGrams: 0,
      nicTotalMl: 15,
      nicTotalGrams: 17.25,
      nicFromLinesMg: 0,
      nicFromNicBaseMg: 300,
      nicTotalMg: 300,
      nicAchievedMgPerMl: 3,
      nicBaseStrengthUsed: 20,
      nicPgPctUsed: 50,
      nicVgPctUsed: 50,
      pgMl: 15.5,
      vgMl: 59.5,
      vpgMl: 0,
      vpgPgMl: 0,
      vpgVgMl: 0,
      vpgGrams: 0,
      sumMl: 100,
      sumGrams: 119.4
    });
    expectNumericFieldsCloseTo(requireLine(result, "cream-line"), {
      ml: 3,
      grams: 3.78,
      pgPct: 0,
      vgPct: 3,
      totalPct: 3,
      nicMgPerMl: 0,
      nicMgTotal: 0
    });
    expectNumericFieldsCloseTo(requireLine(result, "strawberry-line"), {
      ml: 7,
      grams: 7.28,
      pgPct: 7,
      vgPct: 0,
      totalPct: 7,
      nicMgPerMl: 0,
      nicMgTotal: 0
    });
  });

  it("matches the canonical VPG allocation without double-counting its carrier", () => {
    const ingredients = {
      flavor: ingredient("flavor"),
      vpg: ingredient("vpg", {
        kind: "Other",
        carrier: "Mixed",
        pg_pct: 50,
        vg_pct: 50,
        density_g_ml: 1.15
      })
    };

    const result = calcRecipe(ingredients, [{ id: "flavor-line", aromaId: "flavor", percent: 10 }], {
      totalMl: 100,
      targetNicMgPerMl: 0,
      targetPgPct: 50,
      targetVgPct: 50,
      nicBaseStrength: 20,
      nicBaseCarrier: "PG",
      nicBaseDensity: PG_DENSITY_G_PER_ML,
      selectedVpgIngredientId: "vpg"
    });

    expect(result.status).toBe("valid");
    expectNumericFieldsCloseTo(result.totals, {
      flavorMl: 10,
      pgMl: 0,
      vgMl: 10,
      vpgMl: 80,
      vpgPgMl: 40,
      vpgVgMl: 40,
      vpgGrams: 92,
      sumMl: 100,
      sumGrams: 115
    });
  });

  it("fills the remaining volume with VPG and reports the achieved carrier ratio", () => {
    const ingredients = {
      flavor: ingredient("flavor"),
      nicotine: ingredient("nicotine", {
        kind: "Nicotine",
        carrier: "Mixed",
        pg_pct: 50,
        vg_pct: 50,
        nic_strength_mg_ml: 20,
        density_g_ml: 1.15
      }),
      vpg: ingredient("vpg", {
        kind: "Other",
        carrier: "Mixed",
        pg_pct: 30,
        vg_pct: 70,
        density_g_ml: 1.2
      })
    };

    const result = calcRecipe(ingredients, [{ id: "flavor-line", aromaId: "flavor", percent: 10 }], {
      totalMl: 100,
      targetNicMgPerMl: 2,
      targetPgPct: 50,
      targetVgPct: 50,
      vpgOnlyMode: true,
      nicBaseStrength: 20,
      nicBaseCarrier: "Mixed",
      nicBaseDensity: 1.15,
      selectedNicIngredientId: "nicotine",
      selectedVpgIngredientId: "vpg"
    });

    expect(result.status).toBe("valid");
    expect(result.errors).toEqual([]);
    expectNumericFieldsCloseTo(result.totals, {
      nicBaseMl: 10,
      pgMl: 0,
      vgMl: 0,
      vpgMl: 80,
      vpgPgMl: 24,
      vpgVgMl: 56,
      sumMl: 100
    });
  });

  it("requires a selected VPG ingredient in VPG-only mode", () => {
    const result = calcRecipe(
      { flavor: ingredient("flavor") },
      [{ id: "flavor-line", aromaId: "flavor", percent: 10 }],
      {
        totalMl: 100,
        targetNicMgPerMl: 0,
        targetPgPct: 50,
        targetVgPct: 50,
        vpgOnlyMode: true,
        nicBaseStrength: 20,
        nicBaseCarrier: "PG",
        nicBaseDensity: PG_DENSITY_G_PER_ML
      }
    );

    expect(result.status).toBe("invalid");
    expect(result.errors).toContain("ui.warnings.vpgBaseRequired");
    expect(result.totals.vpgMl).toBe(0);
  });

  it("matches a recipe whose flavor line already contributes nicotine", () => {
    const ingredients = {
      nicotineFlavor: ingredient("nicotineFlavor", { nic_strength_mg_ml: 10 }),
      nicotine: ingredient("nicotine", {
        kind: "Nicotine",
        nic_strength_mg_ml: 20
      })
    };

    const result = calcRecipe(
      ingredients,
      [{ id: "nicotine-flavor-line", aromaId: "nicotineFlavor", percent: 5 }],
      {
        totalMl: 60,
        targetNicMgPerMl: 6,
        targetPgPct: 50,
        targetVgPct: 50,
        nicBaseStrength: 20,
        nicBaseCarrier: "PG",
        nicBaseDensity: PG_DENSITY_G_PER_ML,
        selectedNicIngredientId: "nicotine"
      }
    );

    expect(result.status).toBe("valid");
    expectNumericFieldsCloseTo(result.totals, {
      flavorMl: 3,
      flavorGrams: 3.12,
      nicBaseMl: 16.5,
      nicBaseGrams: 17.16,
      nicFromLinesMl: 3,
      nicFromLinesGrams: 3.12,
      nicTotalMl: 19.5,
      nicTotalGrams: 20.28,
      nicFromLinesMg: 30,
      nicFromNicBaseMg: 330,
      nicTotalMg: 360,
      nicAchievedMgPerMl: 6,
      pgMl: 10.5,
      vgMl: 30,
      sumMl: 60,
      sumGrams: 69
    });
  });

  it("keeps micro-percentages stable at the 10 liter application boundary", () => {
    const ingredients = { traceFlavor: ingredient("traceFlavor") };
    const result = calcRecipe(ingredients, [{ id: "trace-line", aromaId: "traceFlavor", percent: 0.0001 }], {
      totalMl: 10_000,
      targetNicMgPerMl: 0,
      targetPgPct: 1,
      targetVgPct: 99,
      nicBaseStrength: 20,
      nicBaseCarrier: "PG",
      nicBaseDensity: PG_DENSITY_G_PER_ML
    });

    expect(result.status).toBe("valid");
    expectNumericFieldsCloseTo(result.totals, {
      flavorPct: 0.0001,
      flavorMl: 0.01,
      flavorGrams: 0.0104,
      pgMl: 99.99,
      vgMl: 9_900,
      sumMl: 10_000,
      sumGrams: 12_578
    });
  });

  it("keeps the smallest persisted volume finite and mass-conserving", () => {
    const result = calcRecipe({}, [], {
      totalMl: 0.001,
      targetNicMgPerMl: 0,
      targetPgPct: 100,
      targetVgPct: 0,
      nicBaseStrength: 20,
      nicBaseCarrier: "PG",
      nicBaseDensity: PG_DENSITY_G_PER_ML
    });

    expect(result.status).toBe("valid");
    expectNumericFieldsCloseTo(result.totals, {
      pgMl: 0.001,
      vgMl: 0,
      sumMl: 0.001,
      sumGrams: 0.00104
    });
    expect(Object.values(result.totals).every(Number.isFinite)).toBe(true);
  });
});
