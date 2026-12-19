import { describe, expect, it } from "vitest";
import type { IngredientRow } from "../../types";
import {
  calcRecipe,
  type CalcResult,
  type RecipeInput,
  type RecipeLine,
  PG_DENSITY_G_PER_ML,
  VG_DENSITY_G_PER_ML
} from "./calculate-mix";

const PROPERTY_RUNS = 250;
const PROPERTY_SEED = 0x5a17c0de;

const ingredient = (id: string, overrides: Partial<IngredientRow> = {}): IngredientRow => ({
  id,
  name: id,
  manufacturer: "PROPERTY-TEST",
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

const createRandom = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const randomBetween = (random: () => number, min: number, max: number) => min + random() * (max - min);
const randomInt = (random: () => number, min: number, max: number) =>
  Math.floor(randomBetween(random, min, max + 1));
const randomVolume = (random: () => number) => 10 ** randomBetween(random, -3, 4);

type GeneratedRecipe = {
  ingredients: Record<string, IngredientRow>;
  lines: RecipeLine[];
  input: RecipeInput;
};

const generateBalancedFlavorRecipe = (random: () => number): GeneratedRecipe => {
  const lineCount = randomInt(random, 1, 8);
  const totalFlavorPct = randomBetween(random, 0, 30);
  const weights = Array.from({ length: lineCount }, () => randomBetween(random, 0.01, 1));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const ingredients: Record<string, IngredientRow> = {};
  const lines = weights.map((weight, index) => {
    const id = `flavor-${index}`;
    const pgPct = randomBetween(random, 0, 100);
    ingredients[id] = ingredient(id, {
      carrier: "Mixed",
      pg_pct: pgPct,
      vg_pct: 100 - pgPct,
      density_g_ml: randomBetween(random, 0.85, 1.5)
    });
    return { id: `line-${index}`, aromaId: id, percent: (weight / weightSum) * totalFlavorPct };
  });

  return {
    ingredients,
    lines,
    input: {
      totalMl: randomVolume(random),
      targetNicMgPerMl: 0,
      targetPgPct: 50,
      targetVgPct: 50,
      nicBaseStrength: 20,
      nicBaseCarrier: "PG",
      nicBaseDensity: PG_DENSITY_G_PER_ML,
      precedence: random() < 0.5 ? "PG" : "VG"
    }
  };
};

const expectClose = (actual: number, expected: number, context: string) => {
  const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-10);
  expect(Math.abs(actual - expected), context).toBeLessThanOrEqual(tolerance);
};

const expectFiniteAndNonNegative = (result: CalcResult, context: string) => {
  for (const [key, value] of Object.entries(result.totals)) {
    expect(Number.isFinite(value), `${context}: totals.${key} must be finite`).toBe(true);
    expect(value, `${context}: totals.${key} must not be negative`).toBeGreaterThanOrEqual(-1e-12);
  }
  for (const [lineId, line] of Object.entries(result.lines)) {
    for (const [key, value] of Object.entries(line)) {
      expect(Number.isFinite(value), `${context}: lines.${lineId}.${key} must be finite`).toBe(true);
      expect(value, `${context}: lines.${lineId}.${key} must not be negative`).toBeGreaterThanOrEqual(-1e-12);
    }
  }
};

const requireLine = (result: CalcResult, lineId: string, context: string) => {
  const line = result.lines[lineId];
  expect(line, `${context}: missing calculation result for ${lineId}`).toBeDefined();
  if (!line) throw new Error(`${context}: missing calculation result for ${lineId}`);
  return line;
};

const linearTotals: Array<keyof CalcResult["totals"]> = [
  "flavorMl",
  "flavorGrams",
  "nicBaseMl",
  "nicBaseGrams",
  "nicFromLinesMl",
  "nicFromLinesGrams",
  "nicTotalMl",
  "nicTotalGrams",
  "nicFromLinesMg",
  "nicFromNicBaseMg",
  "nicTotalMg",
  "pgMl",
  "vgMl",
  "vpgMl",
  "vpgPgMl",
  "vpgVgMl",
  "vpgGrams",
  "sumMl",
  "sumGrams"
];

describe("calcRecipe property invariants", () => {
  it("conserves volume, carrier and mass for generated balanced recipes", () => {
    const random = createRandom(PROPERTY_SEED);

    for (let run = 0; run < PROPERTY_RUNS; run += 1) {
      const recipe = generateBalancedFlavorRecipe(random);
      const result = calcRecipe(recipe.ingredients, recipe.lines, recipe.input);
      const context = `seed=${PROPERTY_SEED}, run=${run}, totalMl=${recipe.input.totalMl}`;
      const lineResults = Object.values(result.lines);
      const lineMl = lineResults.reduce((sum, line) => sum + line.ml, 0);
      const lineGrams = lineResults.reduce((sum, line) => sum + line.grams, 0);
      const linePgMl = lineResults.reduce((sum, line) => sum + (line.pgPct / 100) * recipe.input.totalMl, 0);
      const lineVgMl = lineResults.reduce((sum, line) => sum + (line.vgPct / 100) * recipe.input.totalMl, 0);

      expect(result.status, context).toBe("valid");
      expect(result.errors, context).toEqual([]);
      expectFiniteAndNonNegative(result, context);
      expectClose(result.totals.flavorMl, lineMl, `${context}: flavor volume`);
      expectClose(result.totals.flavorGrams, lineGrams, `${context}: flavor mass`);
      expectClose(result.totals.sumMl, recipe.input.totalMl, `${context}: total volume`);
      expectClose(result.totals.pgMl + linePgMl, recipe.input.totalMl * 0.5, `${context}: PG carrier`);
      expectClose(result.totals.vgMl + lineVgMl, recipe.input.totalMl * 0.5, `${context}: VG carrier`);
      expectClose(
        result.totals.sumGrams,
        lineGrams + result.totals.pgMl * PG_DENSITY_G_PER_ML + result.totals.vgMl * VG_DENSITY_G_PER_ML,
        `${context}: total mass`
      );
    }
  });

  it("scales every extensive result linearly with batch size", () => {
    const random = createRandom(PROPERTY_SEED ^ 0x13579bdf);

    for (let run = 0; run < PROPERTY_RUNS; run += 1) {
      const recipe = generateBalancedFlavorRecipe(random);
      recipe.input.totalMl = randomBetween(random, 0.01, 1_000);
      const scale = randomBetween(random, 0.1, 10);
      const original = calcRecipe(recipe.ingredients, recipe.lines, recipe.input);
      const scaled = calcRecipe(recipe.ingredients, recipe.lines, {
        ...recipe.input,
        totalMl: recipe.input.totalMl * scale
      });
      const context = `seed=${PROPERTY_SEED ^ 0x13579bdf}, run=${run}, scale=${scale}`;

      expect(scaled.status, context).toBe(original.status);
      expect(scaled.errors, context).toEqual(original.errors);
      for (const key of linearTotals) {
        expectClose(scaled.totals[key], original.totals[key] * scale, `${context}: totals.${key}`);
      }
      expectClose(scaled.totals.flavorPct, original.totals.flavorPct, `${context}: flavor percentage`);
      expectClose(
        scaled.totals.nicAchievedMgPerMl,
        original.totals.nicAchievedMgPerMl,
        `${context}: nicotine concentration`
      );
      for (const line of recipe.lines) {
        const originalLine = requireLine(original, line.id, context);
        const scaledLine = requireLine(scaled, line.id, context);
        expectClose(scaledLine.ml, originalLine.ml * scale, `${context}: ${line.id} volume`);
        expectClose(scaledLine.grams, originalLine.grams * scale, `${context}: ${line.id} mass`);
        expectClose(scaledLine.totalPct, originalLine.totalPct, `${context}: ${line.id} percentage`);
      }
    }
  });

  it("is invariant under recipe-line permutation", () => {
    const random = createRandom(PROPERTY_SEED ^ 0x2468ace0);

    for (let run = 0; run < PROPERTY_RUNS; run += 1) {
      const recipe = generateBalancedFlavorRecipe(random);
      const original = calcRecipe(recipe.ingredients, recipe.lines, recipe.input);
      const reversed = calcRecipe(recipe.ingredients, [...recipe.lines].reverse(), recipe.input);
      const context = `seed=${PROPERTY_SEED ^ 0x2468ace0}, run=${run}`;

      expect(reversed.status, context).toBe(original.status);
      expect(reversed.errors, context).toEqual(original.errors);
      for (const key of Object.keys(original.totals) as Array<keyof CalcResult["totals"]>) {
        expectClose(reversed.totals[key], original.totals[key], `${context}: totals.${key}`);
      }
      for (const line of recipe.lines) {
        expect(requireLine(reversed, line.id, context), `${context}: ${line.id}`).toEqual(
          requireLine(original, line.id, context)
        );
      }
    }
  });

  it("conserves nicotine mass for generated base strengths and carriers", () => {
    const random = createRandom(PROPERTY_SEED ^ 0x10203040);

    for (let run = 0; run < PROPERTY_RUNS; run += 1) {
      const totalMl = randomVolume(random);
      const strength = randomBetween(random, 1, 999.99);
      const nicotineVolumeFraction = randomBetween(random, 0, 0.5);
      const targetNicMgPerMl = strength * nicotineVolumeFraction;
      const nicotinePgPct = randomBetween(random, 0, 100);
      const nicotineVgPct = 100 - nicotinePgPct;
      const remainingFraction = 1 - nicotineVolumeFraction;
      const remainingPgFraction = random();
      const targetPgPct =
        nicotineVolumeFraction * nicotinePgPct + remainingFraction * remainingPgFraction * 100;
      const targetVgPct = 100 - targetPgPct;
      const nicotineDensity = randomBetween(random, 0.9, 1.4);
      const ingredients = {
        nicotine: ingredient("nicotine", {
          kind: "Nicotine",
          carrier: "Mixed",
          pg_pct: nicotinePgPct,
          vg_pct: nicotineVgPct,
          nic_strength_mg_ml: strength,
          density_g_ml: nicotineDensity
        })
      };
      const input: RecipeInput = {
        totalMl,
        targetNicMgPerMl,
        targetPgPct,
        targetVgPct,
        nicBaseStrength: strength,
        nicBaseCarrier: "Mixed",
        nicBaseDensity: nicotineDensity,
        selectedNicIngredientId: "nicotine",
        precedence: random() < 0.5 ? "PG" : "VG"
      };
      const result = calcRecipe(ingredients, [], input);
      const context = `seed=${PROPERTY_SEED ^ 0x10203040}, run=${run}, strength=${strength}`;
      const expectedNicotineMl = totalMl * nicotineVolumeFraction;

      expect(result.status, context).toBe("valid");
      expectFiniteAndNonNegative(result, context);
      expectClose(result.totals.nicBaseMl, expectedNicotineMl, `${context}: nicotine volume`);
      expectClose(result.totals.nicFromNicBaseMg, expectedNicotineMl * strength, `${context}: nicotine mass`);
      expectClose(result.totals.nicAchievedMgPerMl, targetNicMgPerMl, `${context}: nicotine concentration`);
      expectClose(result.totals.sumMl, totalMl, `${context}: total volume`);
    }
  });

  it("splits generated VPG bases without creating or losing carrier", () => {
    const random = createRandom(PROPERTY_SEED ^ 0xabcdef01);

    for (let run = 0; run < PROPERTY_RUNS; run += 1) {
      const totalMl = randomVolume(random);
      const targetPgPct = randomBetween(random, 0, 100);
      const targetVgPct = 100 - targetPgPct;
      const vpgPgPct = randomBetween(random, 0, 100);
      const vpgVgPct = 100 - vpgPgPct;
      const vpgDensity = randomBetween(random, 0.9, 1.4);
      const ingredients = {
        vpg: ingredient("vpg", {
          kind: "Other",
          carrier: "Mixed",
          pg_pct: vpgPgPct,
          vg_pct: vpgVgPct,
          density_g_ml: vpgDensity
        })
      };
      const result = calcRecipe(ingredients, [], {
        totalMl,
        targetNicMgPerMl: 0,
        targetPgPct,
        targetVgPct,
        nicBaseStrength: 20,
        nicBaseCarrier: "PG",
        nicBaseDensity: PG_DENSITY_G_PER_ML,
        selectedVpgIngredientId: "vpg",
        precedence: random() < 0.5 ? "PG" : "VG"
      });
      const context = `seed=${PROPERTY_SEED ^ 0xabcdef01}, run=${run}, VPG=${vpgPgPct}/${vpgVgPct}`;

      expect(result.status, context).toBe("valid");
      expectFiniteAndNonNegative(result, context);
      expectClose(
        result.totals.vpgPgMl + result.totals.vpgVgMl,
        result.totals.vpgMl,
        `${context}: VPG split`
      );
      expectClose(result.totals.vpgGrams, result.totals.vpgMl * vpgDensity, `${context}: VPG mass`);
      expectClose(
        result.totals.pgMl + result.totals.vpgPgMl,
        totalMl * (targetPgPct / 100),
        `${context}: PG`
      );
      expectClose(
        result.totals.vgMl + result.totals.vpgVgMl,
        totalMl * (targetVgPct / 100),
        `${context}: VG`
      );
      expectClose(result.totals.sumMl, totalMl, `${context}: total volume`);
    }
  });
});
