import type { CalculatorDefaults } from "../../shared/application/calculator-state-contract";
import { randomUUID } from "node:crypto";
import { recipeExportSnapshots, recipeFlavorIdentity } from "../recipe-flavor-identity";
import { version as appVersion } from "../../../package.json";
import type { VapiDB } from "../db";
import { recipeSharePayloadSchema, type RecipeImportPayload } from "../../shared/contracts/recipe-exchange";
import { recipeImportCommandSchema } from "../../shared/contracts/recipe-import";
import { readCalculatorDefaults } from "./calculator-state-service";
import { defaultNicotineSolutionDensity } from "../../shared/domain/mixing/ingredient-density";
import { recipeImportPayloadToExchangePayload, isImportedRecipeFlavorLine } from "./exchange-recipe-rules";
export function shareFromImport(payload: RecipeImportPayload) {
  const data = recipeImportPayloadToExchangePayload(payload);
  return recipeSharePayloadSchema.parse({
    formatVersion: 3,
    documentType: "vapicore-recipe",
    appVersion: data.appVersion,
    exportedAt: data.exportedAt,
    recipe: {
      name: data.recipe.name,
      steepDays: data.recipe.steepDays ?? null,
      notes: data.recipe.notes ?? null
    },
    lines: data.lines
      .filter((line) => isImportedRecipeFlavorLine(line, {}))
      .map((line) => ({
        manufacturer: line.manufacturer,
        name: line.name,
        percent: Math.min(100, Math.max(0, line.percent))
      }))
  });
}
export function importRecipeCommand(
  db: VapiDB,
  data: ReturnType<typeof shareFromImport>,
  name: string,
  missingMode: "recipe-only" | "wishlist" | "add-to-stash",
  defaults: CalculatorDefaults = readCalculatorDefaults(db)
) {
  const pg = defaults.defaultNicPg,
    vg = defaults.defaultNicVg;
  return recipeImportCommandSchema.parse({
    flavors: data.lines,
    missingMode,
    flavorDensity: defaults.densityFlavor,
    recipe: {
      id: "recipe:" + randomUUID(),
      name,
      target_ml: defaults.defaultRecipeTotalMl,
      target_nic_mg_ml: defaults.defaultTargetNic,
      target_pg_pct: defaults.defaultTargetPg,
      target_vg_pct: defaults.defaultTargetVg,
      nic_base_strength: defaults.defaultNicBaseStrength,
      nic_pg_pct: pg,
      nic_vg_pct: vg,
      nic_base_carrier: pg === 100 ? "PG" : vg === 100 ? "VG" : "Mixed",
      nic_base_density: defaultNicotineSolutionDensity(defaults),
      precedence: "PG",
      is_premix: 0,
      allow_nic_premix: 0,
      rating: 0,
      steep_days: data.recipe.steepDays ?? null,
      steep_alarm_enabled: 0,
      steep_mixed_at: null,
      tags_csv: null,
      categories_csv: null,
      notes: data.recipe.notes ?? null,
      premix_stock_ml: 0,
      premix_track_inventory: 0,
      premix_stock_unit: "physical-ml",
      payload_json: null,
      updated_at: null
    }
  });
}
export function shareFromRecipe(db: VapiDB, id: string) {
  const detail = db.getRecipeWithLines(id);
  if (!detail) throw new Error("RECIPE_NAME_EXISTS");
  const snapshots = recipeExportSnapshots(detail.recipe.payload_json);
  const lines = detail.lines.flatMap((line) => {
    const flavor = recipeFlavorIdentity(db, line, snapshots.get(line.ingredient_id));
    if (!flavor) return [];
    return [
      {
        manufacturer: flavor.manufacturer,
        name: flavor.name,
        percent: Math.min(100, Math.max(0, line.percent))
      }
    ];
  });
  return recipeSharePayloadSchema.parse({
    formatVersion: 3,
    documentType: "vapicore-recipe",
    appVersion,
    exportedAt: new Date().toISOString(),
    recipe: { name: detail.recipe.name, steepDays: detail.recipe.steep_days, notes: detail.recipe.notes },
    lines
  });
}
