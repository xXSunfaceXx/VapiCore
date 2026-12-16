import { currencySchema } from "../shared/zod-helpers";
import { z } from "zod";
import type Database from "better-sqlite3-multiple-ciphers";
import type { CurrencyCode, IngredientRow, RecipeDetail } from "../shared/types";
import { calcRecipe } from "../shared/domain/mixing/calculate-mix";
import { roundTo } from "../shared/utils/math";
import { encodeUserError } from "../shared/user-error";
import { buildRecipeCalculationInput } from "./recipe-calculation-input";

const finiteNonNegative = z.number().finite().nonnegative();
const percentage = finiteNonNegative.max(100);
const componentSchema = z
  .object({
    ingredientId: z.string().min(1),
    name: z.string().default(""),
    manufacturer: z.string().default(""),
    share: percentage,
    pgPct: percentage,
    vgPct: percentage,
    nicStrengthMgMl: finiteNonNegative,
    densityGml: z.number().finite().positive()
  })
  .strict();
const profileSchema = z
  .object({
    version: z.literal(2),
    percent: percentage.positive(),
    pgPct: percentage,
    vgPct: percentage,
    nicStrengthMgMl: finiteNonNegative,
    densityGml: z.number().finite().positive(),
    components: z.array(componentSchema).min(1).max(10_000),
    unitCostMicros: z.number().int().nonnegative().nullable(),
    currency: currencySchema.nullable()
  })
  .strict();

export type PremixInventoryProfile = z.infer<typeof profileSchema>;

export const premixProfileError = (conflict = false): Error =>
  new Error(
    encodeUserError({
      code: conflict ? "MIX_PREMIX_PROFILE_CONFLICT" : "MIX_PREMIX_PROFILE_MISSING"
    })
  );

export const createPremixInventoryProfile = (
  detail: NonNullable<RecipeDetail>,
  ingredients: IngredientRow[],
  cost?: { unitCostMicros: number | null; currency: CurrencyCode }
): PremixInventoryProfile | null => {
  if (Number(detail.recipe.is_premix) !== 1) return null;
  let payload: { target?: Record<string, unknown> };
  try {
    payload = JSON.parse(detail.recipe.payload_json || "{}");
    if (!payload || typeof payload !== "object") return null;
  } catch {
    return null;
  }
  const ingredientsById = Object.fromEntries(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const lines = detail.lines.map((line, index) => ({
    id: String(index),
    aromaId: line.ingredient_id,
    percent: line.percent
  }));
  const input = buildRecipeCalculationInput(detail.recipe, payload, 100);
  const calculation = calcRecipe(ingredientsById, lines, input);
  if (calculation.status === "invalid" || calculation.totals.sumMl <= 0) return null;
  const volumes = new Map<string, number>();
  for (const line of lines) {
    const volume = calculation.lines[line.id]?.ml ?? 0;
    if (volume <= 0) continue;
    volumes.set(line.aromaId, (volumes.get(line.aromaId) ?? 0) + volume);
  }
  if (calculation.totals.nicBaseMl > 0) {
    const nicotineId = input.selectedNicIngredientId;
    if (!nicotineId || !ingredientsById[nicotineId]) return null;
    volumes.set(nicotineId, (volumes.get(nicotineId) ?? 0) + calculation.totals.nicBaseMl);
  }
  const components: Array<z.infer<typeof componentSchema>> = [];
  for (const [ingredientId, volume] of [...volumes].sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0
  )) {
    const ingredient = ingredientsById[ingredientId];
    if (!ingredient) return null;
    const carrierTotal = ingredient.pg_pct + ingredient.vg_pct;
    if (!(carrierTotal > 0)) return null;
    components.push({
      ingredientId,
      name: ingredient.name,
      manufacturer: ingredient.manufacturer,
      share: roundTo((volume / calculation.totals.sumMl) * 100, 12),
      pgPct: roundTo((ingredient.pg_pct / carrierTotal) * 100, 12),
      vgPct: roundTo((ingredient.vg_pct / carrierTotal) * 100, 12),
      nicStrengthMgMl: ingredient.kind === "Nicotine" ? Number(ingredient.nic_strength_mg_ml) || 0 : 0,
      densityGml: ingredient.density_g_ml
    });
  }
  const weighted = (key: "pgPct" | "vgPct" | "nicStrengthMgMl" | "densityGml") =>
    roundTo(
      components.reduce((total, component) => total + (component.share / 100) * component[key], 0),
      12
    );
  const result = profileSchema.safeParse({
    version: 2,
    percent: roundTo(calculation.totals.sumMl, 12),
    pgPct: Math.min(100, weighted("pgPct")),
    vgPct: Math.min(100, weighted("vgPct")),
    nicStrengthMgMl: weighted("nicStrengthMgMl"),
    densityGml: weighted("densityGml"),
    components,
    unitCostMicros: cost?.unitCostMicros ?? null,
    currency: cost?.currency ?? null
  });
  return result.success ? result.data : null;
};

export const samePremixComposition = (
  left: PremixInventoryProfile,
  right: PremixInventoryProfile
): boolean => {
  const composition = (profile: PremixInventoryProfile) => ({
    ...profile,
    unitCostMicros: null,
    currency: null,
    components: profile.components.map((component) => ({ ...component, name: "", manufacturer: "" }))
  });
  return JSON.stringify(composition(left)) === JSON.stringify(composition(right));
};

export const combinePremixProfiles = (
  before: PremixInventoryProfile | null,
  beforeMl: number,
  incoming: PremixInventoryProfile | null,
  addedMl: number
): PremixInventoryProfile | null => {
  if (beforeMl <= 0) return incoming;
  if (!before && !incoming) return null;
  if (!before || !incoming) throw premixProfileError();
  if (!samePremixComposition(before, incoming)) throw premixProfileError(true);
  const costsKnown =
    before.unitCostMicros !== null &&
    incoming.unitCostMicros !== null &&
    before.currency !== null &&
    before.currency === incoming.currency;
  return {
    ...before,
    unitCostMicros: costsKnown
      ? Math.round(
          (beforeMl * before.unitCostMicros! + addedMl * incoming.unitCostMicros!) / (beforeMl + addedMl)
        )
      : null,
    currency: costsKnown ? before.currency : null
  };
};

export class PremixInventoryStore {
  constructor(private readonly db: Database.Database) {}

  read(recipeId: string, scopeId = ""): PremixInventoryProfile | null {
    const row = this.db
      .prepare("SELECT profile_json FROM premix_inventory_profiles WHERE recipe_id = ? AND scope_id = ?")
      .get(recipeId, scopeId) as { profile_json: string } | undefined;
    if (!row) return null;
    try {
      const raw: unknown = JSON.parse(row.profile_json);
      const previous = profileSchema.extend({ version: z.literal(1) }).safeParse(raw);
      if (previous.success) {
        const aromaShare = previous.data.components
          .filter((entry) => entry.nicStrengthMgMl === 0)
          .reduce((sum, entry) => sum + entry.share, 0);
        if (aromaShare <= 0) throw premixProfileError();
        return profileSchema.parse({
          ...previous.data,
          version: 2,
          percent: roundTo((previous.data.percent * 100) / aromaShare, 12)
        });
      }
      return profileSchema.parse(raw);
    } catch {
      throw premixProfileError();
    }
  }

  write(recipeId: string, scopeId: string, profile: PremixInventoryProfile | null): void {
    if (!profile) {
      this.db
        .prepare("DELETE FROM premix_inventory_profiles WHERE recipe_id = ? AND scope_id = ?")
        .run(recipeId, scopeId);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO premix_inventory_profiles (recipe_id, scope_id, profile_json) VALUES (?, ?, ?)
      ON CONFLICT(recipe_id, scope_id) DO UPDATE SET profile_json = excluded.profile_json`
      )
      .run(recipeId, scopeId, JSON.stringify(profileSchema.parse(profile)));
  }

  changeQuantity(
    recipeId: string,
    scopeId: string,
    beforeMl: number,
    afterMl: number,
    incoming: PremixInventoryProfile | null
  ): void {
    if (afterMl <= 0) this.write(recipeId, scopeId, null);
    else if (afterMl > beforeMl) {
      this.write(
        recipeId,
        scopeId,
        combinePremixProfiles(this.read(recipeId, scopeId), beforeMl, incoming, afterMl - beforeMl)
      );
    }
  }
}
