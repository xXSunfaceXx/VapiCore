import { manufacturerEnabled } from "../../shared/application/administration-contract";
import type { CalculationSave } from "../../shared/application/calculator-contract";
import { catalogEntryId } from "../../shared/application/catalog-contract";
import {
  indexOwnedPlannedFlavors,
  readPlannedFlavor,
  type PlannedFlavor
} from "../../shared/application/planned-flavor";
import { canonicalFlavorKey, flavorIdentityMatches } from "../../shared/flavor-identity";
import type { RecipeDetail } from "../../shared/types";
import type { VapiDB } from "../db";
import { readManufacturers } from "./administration-service";
import { catalogManufacturer, catalogRevision } from "./catalog-service";

type Detail = NonNullable<RecipeDetail>;
type Payload = { lines?: Record<string, unknown>[]; target?: Record<string, unknown> };

const changed = (): never => {
  throw new Error("RECIPE_SOURCE_CHANGED");
};
const fields = new Set([
  "ingredientId",
  "catalogRevision",
  "percent",
  "kind",
  "manufacturer",
  "name",
  "pgPct",
  "vgPct",
  "nicMgPerMl"
]);

// Only an explicit, complete catalog selection distinguishes a plan from an
// ordinary ingredient (which may itself have an ATF ID) or an older import.
function plannedLines(detail: Detail) {
  let payload: Payload;
  try {
    payload = JSON.parse(detail.recipe.payload_json ?? "{}");
  } catch {
    return;
  }
  const lines = payload?.lines;
  if (!Array.isArray(lines) || !lines.some((row) => row && Object.hasOwn(row, "catalogRevision"))) return;
  if (detail.recipe.is_premix || lines.length !== detail.lines.length) return changed();
  const plans = new Map<number, PlannedFlavor>();
  for (const [index, row] of lines.entries()) {
    const line = detail.lines[index]!;
    if (
      row?.ingredientId !== line.ingredient_id ||
      row.percent !== line.percent ||
      (line.line_no !== undefined && line.line_no !== index + 1)
    )
      return changed();
    if (!Object.hasOwn(row, "catalogRevision")) continue;
    const plan = readPlannedFlavor(row);
    if (
      !plan ||
      row.pgPct !== 100 ||
      row.vgPct !== 0 ||
      row.nicMgPerMl !== 0 ||
      Object.keys(row).some((key) => !fields.has(key))
    )
      return changed();
    plans.set(index, plan);
  }
  return { payload, lines, plans };
}

/** Exempt only verified plan rows from the normal database source and composition checks. */
export function calculationSourceDetail(db: VapiDB, command: CalculationSave): Detail {
  const planned = plannedLines(command);
  if (!planned) return command;
  if (
    command.fromStock ||
    command.startSteeping ||
    command.intent ||
    command.outputPackage ||
    planned.payload.target?.isPreMix ||
    planned.payload.target?.addToPremixStock
  )
    return changed();
  const enabled = readManufacturers(db).enabled;
  const ingredients = db.listIngredientMergeLookupRows();
  const byId = new Map(ingredients.map((row) => [row.id, row]));
  const owned = new Set(
    ingredients
      .filter((row) => row.kind === "Flavor" && row.is_stashed === 1)
      .map((row) => canonicalFlavorKey(row.manufacturer, row.name))
  );
  const ids = new Set<string>();
  for (const [index, plan] of planned.plans) {
    // The recipe writer derives the line snapshot from the checked payload.
    if (command.lines[index]!.ingredient_snapshot_json != null) return changed();
    const id = catalogEntryId(plan);
    const source = db.getAtfCatalogReference({ id }, false);
    const existing = byId.get(id);
    if (
      !source ||
      catalogRevision(source) !== plan.revision ||
      source.name !== plan.name ||
      catalogManufacturer(source) !== plan.manufacturer ||
      !manufacturerEnabled(source.vendor_abbr?.trim() || source.vendor_name?.trim() || "", enabled) ||
      owned.has(canonicalFlavorKey(plan.manufacturer, plan.name)) ||
      (existing && (existing.kind !== "Flavor" || !flavorIdentityMatches(existing, plan)))
    )
      return changed();
    ids.add(id);
  }
  const lines = command.lines.filter((_, index) => !planned.plans.has(index));
  if (lines.some((row) => ids.has(row.ingredient_id))) return changed();
  return { recipe: command.recipe, lines };
}

/** Resolve all purchases for this mix, keeping unresolved flavors available for the drawer. */
export function resolvePlannedRecipe(db: VapiDB, detail: Detail) {
  const missing = new Map<string, PlannedFlavor>();
  const planned = plannedLines(detail);
  if (!planned) return { detail, missing };
  const lookup = indexOwnedPlannedFlavors(db.listIngredientMergeLookupRows());
  const ids = new Map<number, string>();
  for (const [index, plan] of planned.plans) {
    const match = lookup(plan);
    if (match) ids.set(index, match.id);
    else missing.set(catalogEntryId(plan), plan);
  }
  if (!ids.size) return { detail, missing };
  const sources = new Map(db.listIngredientsByIds([...ids.values()]).map((row) => [row.id, row]));
  const lines = [...detail.lines];
  for (const [index, id] of ids) {
    const ingredient = sources.get(id);
    if (!ingredient || ingredient.kind !== "Flavor" || ingredient.is_stashed !== 1) {
      const plan = planned.plans.get(index)!;
      missing.set(catalogEntryId(plan), plan);
      continue;
    }
    const snapshot = {
      ingredientId: id,
      name: ingredient.name,
      manufacturer: ingredient.manufacturer,
      kind: ingredient.kind,
      percent: lines[index]!.percent,
      pgPct: ingredient.pg_pct,
      vgPct: ingredient.vg_pct,
      density_g_ml: ingredient.density_g_ml,
      nicMgPerMl: 0
    };
    planned.lines[index] = snapshot;
    lines[index] = {
      ...lines[index]!,
      ingredient_id: id,
      ingredient_snapshot_json: JSON.stringify(snapshot)
    };
  }
  return {
    detail: { recipe: { ...detail.recipe, payload_json: JSON.stringify(planned.payload) }, lines },
    missing
  };
}
