import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import type { CurrencyCode } from "../../shared/types";
import {
  baseIngredientKind,
  ingredientCarrier,
  ingredientCompositionsMatch
} from "../../shared/ingredient-composition";
import { ingredientRowSchema, ingredientWriteRowSchema } from "../../shared/contracts/database-records";
import {
  baseMixCommandSchema,
  baseMixContextSchema,
  baseMixFaultSchema
} from "../../shared/application/base-mix-contract";
import { baseRequirements, baseRound, calculateBaseMix } from "../../shared/application/base-mix-calculation";
import type { z } from "zod";
import { readCalculatorDefaults } from "./calculator-state-service";

export class BaseMixError extends Error {
  constructor(readonly code: z.infer<typeof baseMixFaultSchema>) {
    super(code);
  }
}
type Settings = { inventoryAutomationEnabled: boolean; currency: CurrencyCode };
export function getBaseMixContext(db: VapiDB, settings: Settings) {
  const ingredients = db.listIngredients();
  const packageManagementEnabled = db.getPackageManagementStatus().enabled;
  const categories = db.getCategoryCatalog();
  const defaults = readCalculatorDefaults(db);
  const densities = {
    pg: defaults.densityPg,
    vg: defaults.densityVg,
    nicotinePure: defaults.densityNicotinePure
  };
  return baseMixContextSchema.parse({
    ...settings,
    packageManagementEnabled,
    densities,
    categories,
    ingredients: ingredients.filter((row) => row.kind !== "Flavor"),
    revision: createHash("sha256")
      .update(JSON.stringify([settings, packageManagementEnabled, ingredients, densities, categories]))
      .digest("hex")
  });
}
export function commitBaseMix(db: VapiDB, input: unknown, settings: Settings) {
  const parsed = baseMixCommandSchema.safeParse(input);
  if (!parsed.success) throw new BaseMixError("BASE_MIX_INVALID");
  const command = parsed.data;
  return db.runIdempotentMutation("flat-base-mix", command.operationId, command, () => {
    const context = getBaseMixContext(db, settings);
    if (command.revision !== context.revision) throw new BaseMixError("BASE_MIX_CHANGED");
    const availableCategories = new Set(context.categories.entries.map((entry) => entry.id));
    if (command.categories?.some((id) => !availableCategories.has(id)))
      throw new BaseMixError("BASE_MIX_CHANGED");
    const calculation = calculateBaseMix(command.spec, context);
    if (!calculation.ok) throw new BaseMixError("BASE_MIX_INVALID");
    const key = (value: string) => value.trim().normalize("NFC").toLocaleLowerCase("en-US");
    const matches = db
      .listIngredients()
      .filter(
        (row) => key(row.name) === key(command.name) && key(row.manufacturer) === key(command.manufacturer)
      );
    if (matches.length > 1) throw new BaseMixError("BASE_MIX_AMBIGUOUS");
    const existing = matches[0] ?? null;
    const kind = baseIngredientKind(calculation.pg, calculation.vg, calculation.nicotine);
    const composition = {
      kind,
      pg_pct: calculation.pg,
      vg_pct: calculation.vg,
      nic_strength_mg_ml: calculation.nicotine,
      density_g_ml: baseRound(calculation.totalGrams / calculation.totalMl, 6)
    };
    if (existing && !ingredientCompositionsMatch(existing, composition))
      throw new BaseMixError("BASE_MIX_OUTPUT_INCOMPATIBLE");
    const requirements = baseRequirements(calculation.rows);
    if (existing && requirements.has(existing.id)) throw new BaseMixError("BASE_MIX_OUTPUT_SOURCE");
    const expectedSources = context.ingredients.filter((row) => (requirements.get(row.id) ?? 0) > 0);
    const category = kind === "Nicotine" ? "nikotin" : "pgvg";
    const categories = command.categories
      ? command.categories.join(",") || null
      : availableCategories.has(category)
        ? category
        : null;
    const cost = calculation.costPerMl;
    const outputIngredient = existing
      ? ingredientRowSchema.parse(existing)
      : ingredientWriteRowSchema.parse({
          id: `nicmix:${randomUUID()}`,
          name: command.name,
          manufacturer: command.manufacturer,
          ...composition,
          carrier: ingredientCarrier(calculation.pg, calculation.vg),
          user_single_pct: null,
          user_recommended_pct: null,
          user_max_pct: null,
          steep_days: null,
          steep_days_max: null,
          vendor: null,
          purchase_date: null,
          purchase_cost: cost === null ? null : baseRound(cost * calculation.totalMl, 2),
          purchase_volume_ml: cost === null ? null : calculation.totalMl,
          cost_per_ml: cost,
          stock_ml: 0,
          low_stock_threshold_ml: null,
          url: null,
          shop_url: null,
          notes: null,
          rating: 0,
          is_active: 1,
          is_stashed: 1,
          category: null,
          categories_csv: categories,
          tags_csv: command.tags || null,
          atf_stats_json: null,
          atf_stats_updated_at: null
        });
    db.commitBaseIngredientMix({
      operationId: command.operationId,
      packageManagementEnabled: context.packageManagementEnabled,
      expectedOutput: existing,
      expectedSources,
      outputIngredient,
      expectedOutputRevision: existing?.package_inventory_revision ?? 0,
      outputPackage: {
        id: `pkg:${randomUUID()}`,
        label: "",
        capacity_ml: calculation.totalMl,
        remaining_ml: calculation.totalMl,
        storage_container_id: null,
        storage_position: null
      },
      ingredientStockUpdates: expectedSources.map((source) => ({
        ingredientId: source.id,
        expectedStockMl: source.stock_ml ?? 0,
        stockMl: baseRound(Math.max(0, (source.stock_ml ?? 0) - requirements.get(source.id)!))
      })),
      currency: settings.currency
    });
    if (
      existing &&
      (command.categories !== undefined || command.tags !== undefined) &&
      db.bulkUpdateIngredients({
        ids: [existing.id],
        patch: {
          ...(command.categories === undefined ? {} : { categoriesCsv: categories }),
          ...(command.tags === undefined ? {} : { tagsCsv: command.tags || null })
        }
      }) !== 1
    )
      throw new BaseMixError("BASE_MIX_CHANGED");
    const saved = db.getIngredient(outputIngredient.id)!;
    return { ingredientId: saved.id, addedMl: calculation.totalMl, stockMl: saved.stock_ml ?? 0 };
  });
}
