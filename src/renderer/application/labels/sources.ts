import { z } from "zod";
import { buildIngredientQrText } from "../../../shared/application/ingredient-qr";
import type { LabelField } from "../../../shared/application/label-templates";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { buildRecipeQrText } from "../../../shared/application/recipe-qr-protocol";
import { baseIngredientKind } from "../../../shared/ingredient-composition";
import {
  liquidCompositionSchema,
  type LiquidRow,
  type LiquidSummary
} from "../../../shared/liquid-inventory";
import type { IngredientRow, ProductionBatch, RecipeDetail, RecipeRow } from "../../../shared/types";
import { formatDate } from "../../format-date";
import { formatDecimal } from "../../format-number";
import type { Language } from "../../labels";
import { normalizeIngredientSearchQuery as normalize } from "../calculator/ingredient-search";
import { recipeDetails } from "../calculator/recipe-details";
import { isStashedIngredient } from "../ingredients/model";
import { unwrap } from "../operation";
import { statisticsText } from "../statistics/text";
import { workflowText } from "../text";
import type { LabelEntry } from "./entry";

type LabelBridge = Pick<
  ProfileBridge,
  "listIngredients" | "listRecipes" | "listLiquids" | "getRecipe" | "getLiquid"
>;
type SourceRow = IngredientRow | RecipeRow | LiquidSummary | LiquidRow;
type Flavour = NonNullable<ProductionBatch["flavours"]>[number];
export type LabelOption = LabelEntry & {
  name: string;
  manufacturer: string;
  detail: string;
  ml: number | null;
};
export type LabelSource = LabelOption & {
  fields: Partial<Record<LabelField, string>>;
  qr: string | null;
  flavours: Flavour[];
};

function date(value: string | null | undefined, language: Language, time = false) {
  const formatted = formatDate(value, language, time);
  return formatted === "—" ? "" : formatted;
}

const quantity = (value: number | null | undefined, unit: string, language: Language) =>
  value == null ? "" : formatDecimal(value, language) + " " + unit;
const ratio = (pg: number | null, vg: number | null, language: Language) =>
  pg == null || vg == null ? "" : formatDecimal(pg, language) + "/" + formatDecimal(vg, language) + " PG/VG";

function kindOf(row: SourceRow): LabelEntry["kind"] {
  if ("kind" in row) return "ingredient";
  if ("is_premix" in row) return row.is_premix ? "premix" : "recipe";
  return "liquid";
}

// Stock and purchase quantities can cover multiple bottles. Only fill in a known amount.
function volume(row: SourceRow, batch: ProductionBatch | undefined) {
  if ("is_premix" in row && !row.is_premix) return row.target_ml > 0 ? row.target_ml : null;
  const count = "is_premix" in row ? row.primary_package_count : row.package_count;
  if ((count ?? 0) > 1 && !batch?.package_id) return null;
  const amount = batch?.produced_ml ?? ("produced_ml" in row && row.snapshot_known ? row.produced_ml : 0);
  return amount > 0 ? amount : null;
}

function option(row: SourceRow, batch: ProductionBatch | undefined, language: Language): LabelOption {
  const ml = volume(row, batch);
  const mixed = batch?.mixed_at ?? ("mixed_at" in row ? row.mixed_at : null);
  const strength = "nic_mg_ml" in row ? row.nic_mg_ml : batch?.nic_strength_mg_ml;
  return {
    id: row.id,
    kind: kindOf(row),
    name: row.name,
    manufacturer: "manufacturer" in row ? row.manufacturer.trim() : "",
    ...(batch && { batch: batch.code }),
    ml,
    detail: [date(mixed, language, true), quantity(ml, "ml", language), quantity(strength, "mg/ml", language)]
      .filter(Boolean)
      .join(" · ")
  };
}

export async function listLabelOptions(
  bridge: LabelBridge,
  kind: LabelEntry["kind"],
  language: Language
): Promise<LabelOption[]> {
  const rows: SourceRow[] =
    kind === "ingredient"
      ? (await unwrap(bridge.listIngredients())).filter(isStashedIngredient)
      : kind === "liquid"
        ? await unwrap(bridge.listLiquids())
        : (await unwrap(bridge.listRecipes())).filter((row) => kindOf(row) === kind);
  return rows.flatMap((row) =>
    row.production_batches?.length
      ? row.production_batches.map((batch) => option(row, batch, language))
      : [option(row, undefined, language)]
  );
}

export function filterLabelOptions(
  options: readonly LabelOption[],
  name: string,
  manufacturer: string
): LabelOption[] {
  const query = normalize(name);
  const maker = normalize(manufacturer);
  return options.filter(
    (item) =>
      (!query || normalize(item.name + " " + (item.batch ?? "")).includes(query)) &&
      (item.kind !== "ingredient" || !maker || normalize(item.manufacturer).includes(maker))
  );
}

function selectBatch(row: SourceRow, target: LabelEntry) {
  const batches = row.production_batches ?? [];
  if (target.batch !== undefined) return batches.find((batch) => batch.code === target.batch) ?? false;
  return batches.length > 1 ? false : batches[0];
}

// Never truncate a recipe to fit a QR code or replace missing lines with today's formula.
function qrText(build: () => string) {
  try {
    return build();
  } catch {
    return null;
  }
}
function recipeQr(name: string, steepDays: number | null, flavours: Flavour[]) {
  if (!flavours.length) return null;
  return qrText(() =>
    buildRecipeQrText({
      formatVersion: 3,
      documentType: "vapicore-recipe",
      appVersion: "VAPIQR1",
      exportedAt: new Date().toISOString(),
      recipe: { name, steepDays },
      lines: flavours
    })
  );
}

function source(row: SourceRow, batch: ProductionBatch | undefined, language: Language): LabelSource {
  const entry = option(row, batch, language);
  return {
    ...entry,
    fields: { name: row.name, menge: quantity(entry.ml, "ml", language) },
    qr: null,
    flavours: []
  };
}

function ingredientSource(
  row: IngredientRow,
  batch: ProductionBatch | undefined,
  language: Language
): LabelSource {
  const result = source(row, batch, language);
  const pgPct = batch?.pg_pct ?? row.pg_pct;
  const vgPct = batch?.vg_pct ?? row.vg_pct;
  const nic = batch?.nic_strength_mg_ml ?? row.nic_strength_mg_ml;
  const kind =
    batch?.nic_strength_mg_ml != null ? baseIngredientKind(pgPct, vgPct, batch.nic_strength_mg_ml) : row.kind;
  result.fields.art = workflowText(language)(`labels.typeColor.${kind}`);
  result.fields.hersteller = result.manufacturer;
  if (kind === "Flavor") {
    result.fields.dosierung = quantity(row.user_recommended_pct, "%", language);
  } else {
    result.fields.verhaeltnis = ratio(pgPct, vgPct, language);
    if (kind === "Nicotine") result.fields.nikotin = quantity(nic, "mg/ml", language);
    if (batch || row.id.startsWith("nicmix:")) {
      result.fields.datum = date(batch?.mixed_at, language);
      result.fields.charge = batch?.code ?? "";
    }
  }
  result.qr = qrText(() =>
    buildIngredientQrText({
      name: row.name,
      manufacturer: result.manufacturer,
      kind,
      pgPct,
      vgPct,
      ...(kind === "Nicotine" && nic != null && { nicotineMgMl: nic })
    })
  );
  return result;
}

async function savedFlavours(bridge: LabelBridge, detail: NonNullable<RecipeDetail>): Promise<Flavour[]> {
  let data = recipeDetails(detail, []);
  if (data.rows.some((row) => !row.name || !row.kind || !row.manufacturer))
    data = recipeDetails(detail, await unwrap(bridge.listIngredients()));
  if (
    data.incomplete ||
    data.rows.some((row) => row.kind !== "Flavor" || !row.name || row.name === row.ingredientId)
  )
    return [];
  return data.rows
    .filter((row) => row.percent > 0)
    .map(({ name, manufacturer, percent }) => ({ name, manufacturer, percent }));
}

async function recipeSource(
  bridge: LabelBridge,
  detail: NonNullable<RecipeDetail>,
  batch: ProductionBatch | undefined,
  language: Language
): Promise<LabelSource> {
  const row = detail.recipe;
  const result = source(row, batch, language);
  const text = workflowText(language);
  const days = row.steep_days;
  const flavours = batch ? (batch.flavours ?? []) : await savedFlavours(bridge, detail);
  result.flavours = flavours;
  result.qr = recipeQr(row.name, row.is_premix ? null : days, flavours);
  result.fields.datum = date(batch?.mixed_at, language);
  result.fields.charge = batch?.code ?? "";
  if (row.is_premix) {
    const dosage = batch
      ? batch.premix_percent
      : !row.allow_nic_premix && flavours.length
        ? flavours.reduce((sum, line) => sum + line.percent, 0)
        : null;
    result.fields.art = text("ui.kind.premix");
    result.fields.dosierung = quantity(dosage, "%", language);
  } else {
    result.fields.art = text("ui.kind.recipe");
    result.fields.verhaeltnis = ratio(row.target_pg_pct, row.target_vg_pct, language);
    result.fields.nikotin = quantity(row.target_nic_mg_ml, "mg/ml", language);
    result.fields.reif = "";
    result.fields.reifetage =
      days === null ? "" : text(days === 1 ? "ui.recipe.daySingular" : "ui.recipe.dayPlural", { days });
  }
  return result;
}

const snapshotSchema = liquidCompositionSchema.extend({
  profile: z
    .object({
      components: z.array(
        z.object({ name: z.string(), manufacturer: z.string(), nicStrengthMgMl: z.number().nonnegative() })
      )
    })
    .optional()
});
function liquidFlavours(row: LiquidRow): Flavour[] {
  if (!row.snapshot_known || row.snapshot_json.length > 4_000_000) return [];
  try {
    const { formula, components, profile } = snapshotSchema.parse(JSON.parse(row.snapshot_json));
    if (profile) {
      // The saved premix formula follows the component order and can contain nicotine.
      if (
        profile.components.length !== formula.length ||
        profile.components.some(
          (part, i) =>
            !part.name || part.name !== formula[i]?.name || part.manufacturer !== formula[i]?.manufacturer
        )
      )
        return [];
      return formula.filter((line, i) => line.percent > 0 && profile.components[i]?.nicStrengthMgMl === 0);
    }
    // Components and formula need not be in the same order. Refuse an ambiguous
    // identity instead of publishing a nicotine row or a partial flavour list.
    const identity = (line: { name: string; manufacturer: string }) =>
      JSON.stringify([line.name, line.manufacturer]);
    const flavours = new Set(components.filter((c) => c.kind === "Flavor").map(identity));
    const others = new Set(components.filter((c) => c.kind !== "Flavor").map(identity));
    const lines: Flavour[] = [];
    for (const line of formula) {
      if (line.percent <= 0) continue;
      const key = identity(line);
      if (flavours.has(key) === others.has(key)) return [];
      if (flavours.has(key)) lines.push(line);
    }
    return new Set(lines.map(identity)).size === flavours.size ? lines : [];
  } catch {
    return [];
  }
}

function liquidSource(row: LiquidRow, batch: ProductionBatch | undefined, language: Language): LabelSource {
  const result = source(row, batch, language);
  result.flavours = liquidFlavours(row);
  result.qr = recipeQr(row.name, row.steep_days, result.flavours);
  result.fields.art = statisticsText(language)("liquid");
  result.fields.nikotin = quantity(row.nic_mg_ml, "mg/ml", language);
  result.fields.verhaeltnis = ratio(row.pg_pct, row.vg_pct, language);
  result.fields.datum = date(batch?.mixed_at ?? row.mixed_at, language);
  result.fields.charge = batch?.code ?? "";
  const ready = new Date(Date.parse(row.steep_started_at ?? "") + row.steep_days * 86_400_000);
  result.fields.reif = Number.isFinite(ready.getTime()) ? date(ready.toISOString(), language) : "";
  return result;
}

export async function loadLabelSource(
  bridge: LabelBridge,
  target: LabelEntry,
  language: Language
): Promise<LabelSource | null> {
  const { id, kind } = target;
  if (kind === "ingredient") {
    const row = (await unwrap(bridge.listIngredients())).find(
      (item) => item.id === id && isStashedIngredient(item)
    );
    if (!row) return null;
    const batch = selectBatch(row, target);
    return batch === false ? null : ingredientSource(row, batch, language);
  }
  if (kind === "liquid") {
    const snapshot = await unwrap(bridge.getLiquid({ id }));
    if (!snapshot || snapshot.liquid.id !== id) return null;
    const batch = selectBatch(snapshot.liquid, target);
    return batch === false ? null : liquidSource(snapshot.liquid, batch, language);
  }
  const detail = await unwrap(bridge.getRecipe({ id }));
  if (!detail || detail.recipe.id !== id || kindOf(detail.recipe) !== kind) return null;
  const batch = selectBatch(detail.recipe, target);
  return batch === false ? null : recipeSource(bridge, detail, batch, language);
}
