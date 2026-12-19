import { describe, expect, it, vi } from "vitest";
import type { IngredientRow, RecipeDetail, RecipeRow } from "../shared/types";
import { parseRecipeMixStockShortages } from "../shared/domain/inventory/recipe-mix-stock";
import { recordRecipeMixResultSchema } from "../shared/contracts/ipc-responses";
import { createRecipeMixService } from "./recipe-mix-service";

const flavor: IngredientRow = {
  id: "flavor-1",
  name: "Flavor",
  manufacturer: "Test",
  kind: "Flavor",
  carrier: "PG",
  pg_pct: 100,
  vg_pct: 0,
  nic_strength_mg_ml: null,
  density_g_ml: 1.04,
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
  stock_ml: 200,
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
};

const createRecipe = (overrides: Partial<RecipeRow> = {}): RecipeRow => ({
  id: "recipe-1",
  name: "Recipe",
  target_ml: 100,
  target_nic_mg_ml: 0,
  target_pg_pct: 50,
  target_vg_pct: 50,
  nic_base_strength: 20,
  nic_pg_pct: 100,
  nic_vg_pct: 0,
  nic_base_carrier: "PG",
  nic_base_density: 1.04,
  precedence: "PG",
  is_premix: 1,
  allow_nic_premix: 0,
  rating: 0,
  steep_days: 7,
  steep_alarm_enabled: 0,
  steep_mixed_at: null,
  tags_csv: null,
  categories_csv: null,
  notes: null,
  premix_stock_ml: null,
  premix_track_inventory: 0,
  premix_stock_unit: "physical-ml",
  payload_json: JSON.stringify({
    recipe: { analytics: { mixCount: 0, mixEvents: [] } },
    target: { nicBaseOnlyMode: false },
    lines: [
      {
        ingredientId: "flavor-1",
        pgPct: 10,
        vgPct: 0,
        nicMgPerMl: 0,
        ml: 10,
        grams: 10.4
      }
    ]
  }),
  updated_at: "2026-07-12 10:00:00",
  ...overrides
});

const createDetail = (recipe = createRecipe()): RecipeDetail => ({
  recipe,
  lines: [
    {
      recipe_id: recipe.id,
      line_no: 1,
      ingredient_id: flavor.id,
      percent: 10,
      ingredient_snapshot_json: null
    }
  ]
});

const createHarness = (
  detail = createDetail(),
  ingredients: IngredientRow[] = [flavor],
  inventoryAutomationEnabled = () => true
) => {
  const commitRecipeMix = vi.fn();
  const db = {
    getRecipeWithLines: vi.fn(() => detail),
    listIngredientsByIds: vi.fn(() => ingredients),
    commitRecipeMix
  };
  const service = createRecipeMixService({
    db,
    inventoryAutomationEnabled,
    now: () => new Date("2026-07-12T12:00:00.000Z")
  });
  return { service, db, commitRecipeMix };
};

describe("recipe mix service", () => {
  it("records a calculated liquid without ingredient stock or selected pure bases when automation is off", () => {
    const { service, commitRecipeMix } = createHarness(
      createDetail(createRecipe({ is_premix: 0 })),
      [{ ...flavor, stock_ml: 0, cost_per_ml: 2, package_management_enabled: 1 }],
      () => false
    );
    const result = service.recordRecipeMix({
      recipeId: "recipe-1",
      amountMl: 100,
      amountMode: "calculation-basis",
      startSteeping: true,
      deductIngredientStock: false
    });
    expect(result.producedBatchMl).toBe(100);
    expect(result.ingredientStockUpdates).toEqual([]);
    expect(result.costComplete).toBe(false);
    const batch = commitRecipeMix.mock.calls[0]![3];
    expect(JSON.parse(batch.batch.recipe_snapshot_json)).toMatchObject({
      startSteeping: true,
      deductIngredientStock: false,
      actual: { pgPct: 50, vgPct: 50 }
    });
    expect(batch.components).toHaveLength(3);
    for (const component of batch.components) {
      expect(component.tracked_ml).toBe(0);
      expect(component.untracked_ml).toBe(component.amount_ml);
      expect(component.cost_status).toBe("unknown");
    }
  });

  it("rejects bypassing ingredient deductions while automation is enabled", () => {
    const { service, commitRecipeMix } = createHarness();
    expect(() =>
      service.recordRecipeMix({
        recipeId: "recipe-1",
        amountMl: 100,
        amountMode: "calculation-basis",
        startSteeping: false,
        deductIngredientStock: false
      })
    ).toThrow("MIX_STOCK_REQUIRED");
    expect(commitRecipeMix).not.toHaveBeenCalled();
  });

  it.each([0, 200])("still validates voluntary stock mixing with automation off (stock %s)", (stockMl) => {
    const { service, commitRecipeMix } = createHarness(
      createDetail(),
      [{ ...flavor, stock_ml: stockMl }],
      () => false
    );
    const command = {
      recipeId: "recipe-1",
      amountMl: 100,
      amountMode: "calculation-basis" as const,
      startSteeping: false,
      deductIngredientStock: true
    };
    if (stockMl === 0) {
      expect(() => service.recordRecipeMix(command)).toThrow();
      expect(commitRecipeMix).not.toHaveBeenCalled();
    } else {
      expect(service.recordRecipeMix(command).ingredientStockUpdates).toEqual([
        { ingredientId: flavor.id, expectedStockMl: 200, stockMl: 190 }
      ]);
    }
  });

  it("records physical premix output from a calculation-basis amount", () => {
    const { service, commitRecipeMix } = createHarness();

    const result = service.recordRecipeMix({
      recipeId: "recipe-1",
      amountMl: 100,
      amountMode: "calculation-basis",
      startSteeping: true
    });

    expect(recordRecipeMixResultSchema.parse(result)).toEqual(result);
    expect(result.calculationBatchMl).toBe(100);
    expect(result.producedBatchMl).toBe(10);
    expect(result.addToStockMl).toBe(10);
    expect(result.costComplete).toBe(false);
    expect(result.ingredientStockUpdates).toEqual([
      { ingredientId: "flavor-1", expectedStockMl: 200, stockMl: 190 }
    ]);
    expect(commitRecipeMix).toHaveBeenCalledTimes(1);
    const committedRecipe = commitRecipeMix.mock.calls[0]?.[0] as RecipeRow;
    expect(committedRecipe.premix_stock_ml).toBe(10);
    expect(committedRecipe.steep_mixed_at).toBeNull();
    expect(committedRecipe.steep_alarm_enabled).toBe(0);
    expect(committedRecipe.steep_days).toBe(7);
    const payload = JSON.parse(String(committedRecipe.payload_json)) as {
      recipe?: {
        steeping?: { alarmEnabled?: boolean; mixedAt?: string | null };
        analytics?: { mixEvents?: Array<{ batchMl?: number }> };
      };
    };
    expect(payload.recipe?.steeping).toBeUndefined();
    expect(payload.recipe?.analytics?.mixEvents?.[0]?.batchMl).toBe(10);
  });

  it("stores immutable component prices and a fixed-point batch total", () => {
    const pricedFlavor = { ...flavor, cost_per_ml: 0.25 };
    const { service, commitRecipeMix } = createHarness(createDetail(), [pricedFlavor]);

    const result = service.recordRecipeMix({
      recipeId: "recipe-1",
      amountMl: 100,
      amountMode: "calculation-basis",
      startSteeping: false,
      currency: "GBP"
    });

    expect(result.totalCostMicros).toBe(2_500_000);
    expect(result.currency).toBe("GBP");
    expect(result.costComplete).toBe(true);
    const batchCommit = commitRecipeMix.mock.calls[0]?.[3];
    expect(batchCommit.batch).toMatchObject({
      id: result.batchId,
      recipe_id: "recipe-1",
      total_cost_micros: 2_500_000,
      currency: "GBP",
      cost_complete: 1
    });
    expect(batchCommit.components).toHaveLength(1);
    expect(batchCommit.components[0]).toMatchObject({
      item_id: "flavor-1",
      item_name_snapshot: "Flavor",
      amount_ml: 10,
      unit_cost_micros: 250_000,
      total_cost_micros: 2_500_000,
      cost_status: "known"
    });
  });

  it("derives the recipe basis from a requested physical premix amount", () => {
    const { service } = createHarness();

    const result = service.recordRecipeMix({
      recipeId: "recipe-1",
      amountMl: 10,
      amountMode: "produced-volume",
      startSteeping: false
    });

    expect(result.calculationBatchMl).toBe(100);
    expect(result.producedBatchMl).toBe(10);
    expect(result.ingredientStockUpdates[0]?.stockMl).toBe(190);
  });

  it("blocks the complete mix and reports aggregated stock shortages", () => {
    const recipe = createRecipe();
    const detail: RecipeDetail = {
      recipe,
      lines: [
        { recipe_id: recipe.id, line_no: 1, ingredient_id: flavor.id, percent: 6 },
        { recipe_id: recipe.id, line_no: 2, ingredient_id: flavor.id, percent: 5 }
      ]
    };
    const { service, commitRecipeMix } = createHarness(detail, [{ ...flavor, stock_ml: 10 }]);

    let thrown: unknown;
    try {
      service.recordRecipeMix({
        recipeId: "recipe-1",
        amountMl: 100,
        amountMode: "calculation-basis",
        startSteeping: true
      });
    } catch (err) {
      thrown = err;
    }

    expect(parseRecipeMixStockShortages(thrown)).toEqual([
      expect.objectContaining({
        ingredientId: "flavor-1",
        requiredMl: 11,
        availableMl: 10,
        shortfallMl: 1,
        reason: "insufficient-stock"
      })
    ]);
    expect(commitRecipeMix).not.toHaveBeenCalled();
  });

  it("treats a missing stock value as unavailable instead of zero stock", () => {
    const { service, commitRecipeMix } = createHarness(createDetail(), [{ ...flavor, stock_ml: null }]);

    let thrown: unknown;
    try {
      service.recordRecipeMix({
        recipeId: "recipe-1",
        amountMl: 100,
        amountMode: "calculation-basis",
        startSteeping: false
      });
    } catch (err) {
      thrown = err;
    }

    expect(parseRecipeMixStockShortages(thrown)).toEqual([
      expect.objectContaining({ ingredientId: "flavor-1", availableMl: null, reason: "missing-stock" })
    ]);
    expect(commitRecipeMix).not.toHaveBeenCalled();
  });

  it("uses only aromas and explicitly enabled nicotine for physical premix stock", () => {
    const nicotine: IngredientRow = {
      ...flavor,
      id: "nicotine-1",
      name: "Nicotine",
      kind: "Nicotine",
      nic_strength_mg_ml: 100,
      stock_ml: 100
    };
    const pg: IngredientRow = {
      ...flavor,
      id: "pg-1",
      name: "PG",
      kind: "PG",
      stock_ml: 100
    };
    const recipe = createRecipe({
      target_nic_mg_ml: 3,
      allow_nic_premix: 1,
      payload_json: JSON.stringify({
        target: { selectedNicIngredientId: nicotine.id }
      })
    });
    const detail: RecipeDetail = {
      recipe,
      lines: [
        { recipe_id: recipe.id, line_no: 1, ingredient_id: flavor.id, percent: 10 },
        { recipe_id: recipe.id, line_no: 2, ingredient_id: pg.id, percent: 90 }
      ]
    };
    const { service } = createHarness(detail, [flavor, nicotine, pg]);

    const result = service.recordRecipeMix({
      recipeId: recipe.id,
      amountMl: 100,
      amountMode: "calculation-basis",
      startSteeping: false
    });

    expect(result.producedBatchMl).toBe(13);
    expect(result.addToStockMl).toBe(13);
    expect(result.ingredientStockUpdates).toEqual(
      expect.arrayContaining([
        { ingredientId: flavor.id, expectedStockMl: 200, stockMl: 190 },
        { ingredientId: nicotine.id, expectedStockMl: 100, stockMl: 97 }
      ])
    );
    expect(result.ingredientStockUpdates.some((update) => update.ingredientId === pg.id)).toBe(false);
  });

  it("reports every missing or insufficient ingredient needed by a regular liquid", () => {
    const regularRecipe = createRecipe({ is_premix: 0 });
    const { service, commitRecipeMix } = createHarness(createDetail(regularRecipe), [
      { ...flavor, stock_ml: 5 }
    ]);

    let thrown: unknown;
    try {
      service.recordRecipeMix({
        recipeId: regularRecipe.id,
        amountMl: 100,
        amountMode: "calculation-basis",
        startSteeping: false
      });
    } catch (err) {
      thrown = err;
    }

    expect(parseRecipeMixStockShortages(thrown)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ingredientId: "flavor-1", requiredMl: 10, availableMl: 5 }),
        expect.objectContaining({
          ingredientId: null,
          ingredientName: "PG base",
          reason: "missing-selection"
        }),
        expect.objectContaining({
          ingredientId: null,
          ingredientName: "VG base",
          reason: "missing-selection"
        })
      ])
    );
    expect(parseRecipeMixStockShortages(thrown)).toHaveLength(3);
    expect(commitRecipeMix).not.toHaveBeenCalled();
  });

  it("rejects an invalid recipe before any database commit", () => {
    const invalidRecipe = createRecipe({
      is_premix: 0,
      target_pg_pct: 60,
      target_vg_pct: 30
    });
    const { service, commitRecipeMix } = createHarness(createDetail(invalidRecipe));

    expect(() =>
      service.recordRecipeMix({
        recipeId: invalidRecipe.id,
        amountMl: 100,
        amountMode: "calculation-basis",
        startSteeping: true
      })
    ).toThrow("Recipe mix invalid");
    expect(commitRecipeMix).not.toHaveBeenCalled();
  });

  it("blocks tracked use of legacy premix stock until it is reviewed", () => {
    const legacyRecipe = createRecipe({
      premix_track_inventory: 1,
      premix_stock_ml: 100,
      premix_stock_unit: "legacy-unknown"
    });
    const { service, commitRecipeMix } = createHarness(createDetail(legacyRecipe));

    expect(() =>
      service.recordRecipeMix({
        recipeId: legacyRecipe.id,
        amountMl: 100,
        amountMode: "calculation-basis",
        startSteeping: true
      })
    ).toThrow("legacy premix stock requires review");
    expect(commitRecipeMix).not.toHaveBeenCalled();
  });
});
