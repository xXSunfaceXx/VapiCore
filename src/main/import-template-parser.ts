import fs from "node:fs";
import path from "node:path";
import {
  inspectImportTemplate,
  importTemplateFields,
  type ImportTemplateIngredientMetadata,
  type ImportTemplateFieldKey,
  type ImportTemplateKind
} from "../shared/application/import-template";
import { ingredientWriteRowSchema } from "../shared/contracts/database-records";
import { parseRecipeSharePayload, type RecipeSharePayload } from "../shared/contracts/recipe-exchange";
import { createImportedIngredientId, canonicalFlavorKey } from "../shared/flavor-identity";
import { normalizeManufacturerIdentityLabel } from "../shared/manufacturer";
import { atfFlavorSlugFromUrl } from "../shared/atf-identity";
import { PG_DENSITY_G_PER_ML } from "../shared/constants";
import { defaultCalculatorDefaults } from "../shared/application/calculator-state-contract";
import { ingredientDensity } from "../shared/domain/mixing/ingredient-density";
import type { IngredientRow } from "../shared/types";
import { parseCsvTable, csvImportError } from "../shared/utils/csv";
import { encodeUserError, parseUserError } from "../shared/user-error";
import { assertImportRowLimit, MAX_RECIPE_IMPORT_ROWS, importFileLimitBytes } from "./import-limits";

type Cells = Partial<Record<ImportTemplateFieldKey, string>>;
const invalid = (row: number, field: string) =>
  new Error(
    `Invalid template field. ${encodeUserError({ code: "IMPORT_FIELD_INVALID", params: { row, field } })}`
  );
function readTemplate(text: string, kind: ImportTemplateKind) {
  const header = inspectImportTemplate(text);
  if (!header || header.kind !== kind) throw csvImportError(1, "Invalid template header.");
  if (header.headers.length > 100 || header.headers.some((value) => !value.trim() || value.length > 512)) {
    throw csvImportError(1, "Invalid template columns.");
  }
  const known = header.columns.filter((key) => key !== null);
  if (new Set(known).size !== known.length) throw csvImportError(1, "Duplicate template columns.");
  for (const field of importTemplateFields(kind, "en")) {
    if (field.required && !known.includes(field.key)) throw invalid(1, field.header);
  }
  const table = parseCsvTable(text.replace(/^\uFEFF/, ""), header.delimiter, true);
  const rows = table.slice(1);
  assertImportRowLimit(rows.length, "VapiCore template");
  if (!rows.length) throw csvImportError(2, "Empty template.");
  const values = rows.map((row, index) => {
    if (row.length !== header.columns.length)
      throw csvImportError(index + 2, "Column count differs from header.");
    const cells: Cells = {};
    header.columns.forEach((key, cell) => {
      if (key) cells[key] = row[cell]!.trim();
    });
    return cells;
  });
  return { values, ignoredColumns: header.ignoredColumns };
}
function textCell(cells: Cells, key: ImportTemplateFieldKey, row: number, max = 512, required = false) {
  const value = (cells[key] ?? "").trim();
  if ((!value && required) || value.length > max || value.includes("\u0000")) throw invalid(row, key);
  return value || null;
}
function numeric(
  cells: Cells,
  key: ImportTemplateFieldKey,
  row: number,
  options: {
    max?: number;
    positive?: boolean;
    integer?: boolean;
    unit?: "ml" | "%" | "g/ml" | "mg/ml";
    required?: boolean;
  } = {}
): number | null {
  let raw = (cells[key] ?? "").trim();
  if (!raw) {
    if (options.required) throw invalid(row, key);
    return null;
  }
  if (options.unit) raw = raw.replace(new RegExp(`\\s*${options.unit}$`, "i"), "").trim();
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(raw)) throw invalid(row, key);
  const number = Number(raw.replace(",", "."));
  if (
    !Number.isFinite(number) ||
    number > (options.max ?? Number.MAX_SAFE_INTEGER) ||
    (options.positive && number <= 0) ||
    (options.integer && !Number.isSafeInteger(number))
  ) {
    throw invalid(row, key);
  }
  return number;
}
function identity(cells: Cells, row: number) {
  const name = textCell(cells, "name", row, 512, true)!;
  const manufacturer = normalizeManufacturerIdentityLabel(textCell(cells, "manufacturer", row, 256, true)!);
  if (/^(?:https?:\/\/|www\.)/i.test(name) || !manufacturer) throw invalid(row, "name");
  return { name, manufacturer };
}
export type TemplateIngredientImport = {
  rows: IngredientRow[];
  total: number;
  skipped: number;
  ignoredColumns: string[];
  metadata?: ImportTemplateIngredientMetadata[];
};

function ingredientKind(cells: Cells, row: number): IngredientRow["kind"] {
  const value = textCell(cells, "kind", row, 32)?.normalize("NFC").toLowerCase();
  if (!value || ["flavor", "flavour", "aroma", "arôme"].includes(value)) return "Flavor";
  if (["nikotin", "nicotine", "nicotina"].includes(value)) return "Nicotine";
  if (value === "pg") return "PG";
  if (value === "vg") return "VG";
  if (value === "vpg" || value === "other") return "Other";
  throw invalid(row, "kind");
}

function purchaseDateCell(cells: Cells, row: number) {
  const value = textCell(cells, "purchaseDate", row, 10);
  if (!value) return null;
  const isoDate = value.replace(/^(\d{2})([./])(\d{2})\2(\d{4})$/, "$4-$3-$1");
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(isoDate) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== isoDate
  )
    throw invalid(row, "purchaseDate");
  return isoDate;
}

function shopUrlCell(cells: Cells, row: number) {
  const value = textCell(cells, "shopUrl", row, 2000);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || !url.hostname || url.username || url.password)
      throw new Error("Invalid website");
  } catch {
    throw invalid(row, "shopUrl");
  }
  return value;
}

export function parseTemplateIngredients(text: string): TemplateIngredientImport {
  const { values, ignoredColumns } = readTemplate(text, "ingredients");
  const metadata: ImportTemplateIngredientMetadata[] = [];
  const rows = values.map((cells, index) => {
    const row = index + 2;
    const purchaseCost = numeric(cells, "purchaseCost", row);
    const purchaseVolume = numeric(cells, "purchaseVolumeMl", row, { positive: true, unit: "ml" });
    const directPrice = numeric(cells, "costPerMl", row);
    const calculatedPrice =
      purchaseCost !== null && purchaseVolume !== null ? purchaseCost / purchaseVolume : null;
    if (
      directPrice !== null &&
      calculatedPrice !== null &&
      Math.abs(directPrice - calculatedPrice) > 0.000000501
    )
      throw invalid(row, "costPerMl");
    const url = textCell(cells, "atfUrl", row, 2000);
    if (url && !atfFlavorSlugFromUrl(url)) throw invalid(row, "atfUrl");
    const rating = numeric(cells, "rating", row, { max: 5 });
    if (rating !== null && !Number.isInteger(rating * 2)) throw invalid(row, "rating");
    const steepDays = numeric(cells, "steepDays", row, { integer: true });
    const steepDaysMax = numeric(cells, "steepDaysMax", row, { integer: true });
    if (steepDaysMax !== null && (steepDays === null || steepDaysMax <= steepDays))
      throw invalid(row, "steepDaysMax");
    const kind = ingredientKind(cells, row);
    const givenPg = numeric(cells, "pgPct", row, { max: 100, unit: "%" });
    const givenVg = numeric(cells, "vgPct", row, { max: 100, unit: "%" });
    if ((kind === "Other" || kind === "Nicotine") && givenPg === null && givenVg === null)
      throw invalid(row, "pgPct");
    const pg = givenPg ?? (givenVg !== null ? 100 - givenVg : kind === "VG" ? 0 : 100);
    const vg = givenVg ?? 100 - pg;
    const nicotine = numeric(cells, "nicotineMgMl", row, { unit: "mg/ml", required: kind === "Nicotine" });
    if (kind !== "Nicotine" && nicotine !== null) throw invalid(row, "nicotineMgMl");
    const givenDensity = numeric(cells, "density", row, { positive: true, unit: "g/ml" });
    const calculatedDensity = ingredientDensity(
      { kind, pg_pct: pg, vg_pct: vg, nic_strength_mg_ml: nicotine },
      defaultCalculatorDefaults()
    );
    // The user's density defaults are only available in Main. A physical range decision must use those,
    // not the bundled defaults used to produce a provisional parser row.
    const categories =
      textCell(cells, "categoryNames", row, 4000)
        ?.split("|")
        .map((value) => value.trim()) ?? [];
    if (categories.some((value) => !value || value.length > 64)) throw invalid(row, "categoryNames");
    const containerName = textCell(cells, "containerName", row, 24);
    const position = textCell(cells, "position", row, 6);
    if (position && !containerName) throw invalid(row, "containerName");
    const tags = textCell(cells, "tags", row, 4000)
      ?.split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    metadata.push({
      rowIndex: index,
      densityProvided: givenDensity !== null,
      categoryNames: [...new Set(categories)],
      containerName,
      position
    });
    const ingredient: IngredientRow = {
      id: createImportedIngredientId(),
      ...identity(cells, row),
      kind,
      carrier: pg >= 99.999 ? "PG" : vg >= 99.999 ? "VG" : "Mixed",
      pg_pct: pg,
      vg_pct: vg,
      nic_strength_mg_ml: nicotine,
      density_g_ml: givenDensity ?? calculatedDensity ?? PG_DENSITY_G_PER_ML,
      user_single_pct: numeric(cells, "singlePct", row, { max: 100, unit: "%" }),
      user_max_pct: numeric(cells, "maxPct", row, { max: 100, unit: "%" }),
      user_recommended_pct: numeric(cells, "recommendedPct", row, { max: 100, unit: "%" }),
      steep_days: steepDays,
      steep_days_max: steepDaysMax,
      vendor: textCell(cells, "vendor", row, 512),
      purchase_date: purchaseDateCell(cells, row),
      purchase_cost: purchaseCost,
      purchase_volume_ml: purchaseVolume,
      cost_per_ml: directPrice ?? calculatedPrice,
      stock_ml: numeric(cells, "stockMl", row, { unit: "ml" }),
      low_stock_threshold_ml: numeric(cells, "lowStockMl", row, { unit: "ml" }),
      url,
      shop_url: shopUrlCell(cells, row),
      notes: textCell(cells, "note", row, 200_000),
      rating: rating ?? 0,
      is_active: 1,
      is_stashed: 1,
      category: null,
      categories_csv: null,
      tags_csv: tags?.length ? [...new Set(tags)].join(",") : null,
      atf_stats_json: null,
      atf_stats_updated_at: null
    };
    // Validate without replacing missing optional values with schema defaults.
    const checked = ingredientWriteRowSchema.safeParse(ingredient);
    if (!checked.success) throw invalid(row, String(checked.error.issues[0]?.path[0] ?? "record"));
    return ingredient;
  });
  const seen = new Map<string, string>();
  rows.forEach((row, index) => {
    const key = JSON.stringify([row.kind, canonicalFlavorKey(row.manufacturer, row.name)]);
    const content = JSON.stringify({
      ...row,
      id: null,
      name: key,
      manufacturer: key,
      metadata: { ...metadata[index], rowIndex: null }
    });
    const previous = seen.get(key);
    if (previous && previous !== content) throw invalid(index + 2, "name");
    seen.set(key, content);
  });
  return { rows, total: rows.length, skipped: 0, ignoredColumns, metadata };
}
export type TemplateRecipeImport = { recipes: RecipeSharePayload[]; ignoredColumns: string[] };
export function parseTemplateRecipes(text: string): TemplateRecipeImport {
  const { values, ignoredColumns } = readTemplate(text, "recipes");
  type Group = { payload: RecipeSharePayload; identities: Set<string>; sum: number };
  const groups = new Map<string, Group>();
  let active: Group | undefined;
  const namedKey = (value: string) => value.normalize("NFC").toLowerCase();
  for (const [index, cells] of values.entries()) {
    const row = index + 2;
    const key = textCell(cells, "recipeKey", row, 128);
    const name = textCell(cells, "recipeName", row);
    const groupKey = key ? `key:${key}` : name ? `name:${namedKey(name)}` : null;
    let group =
      key || (name && (!active || namedKey(active.payload.recipe.name) !== namedKey(name)))
        ? groups.get(groupKey!)
        : active;
    if (!group) {
      if (!name || !groupKey) throw invalid(row, "recipeName");
      group = {
        payload: {
          formatVersion: 3,
          documentType: "vapicore-recipe",
          appVersion: "external-import",
          exportedAt: new Date().toISOString(),
          recipe: { name },
          lines: []
        },
        identities: new Set(),
        sum: 0
      };
      groups.set(groupKey, group);
      assertImportRowLimit(groups.size, "VapiCore recipes", MAX_RECIPE_IMPORT_ROWS);
    }
    active = group;
    if (name && namedKey(name) !== namedKey(group.payload.recipe.name)) throw invalid(row, "recipeName");
    const steepDays = numeric(cells, "steepDays", row, { integer: true });
    const note = textCell(cells, "note", row, 200_000);
    const metadata = group.payload.recipe;
    if (steepDays !== null) {
      if (metadata.steepDays !== undefined && metadata.steepDays !== steepDays)
        throw invalid(row, "steepDays");
      metadata.steepDays = steepDays;
    }
    if (note !== null) {
      if (metadata.notes !== undefined && metadata.notes !== note) throw invalid(row, "note");
      metadata.notes = note;
    }
    const flavor = identity(cells, row);
    const identityKey = canonicalFlavorKey(flavor.manufacturer, flavor.name);
    if (group.identities.has(identityKey)) throw invalid(row, "name");
    group.identities.add(identityKey);
    const percent = numeric(cells, "percent", row, { max: 100, unit: "%", required: true })!;
    group.sum += percent;
    if (group.sum > 100 + 1e-9) throw invalid(row, "percent");
    group.payload.lines.push({ ...flavor, percent });
    assertImportRowLimit(group.payload.lines.length, "VapiCore recipe flavors", 5000);
  }
  return {
    recipes: Array.from(groups.values(), (group) => parseRecipeSharePayload(group.payload)),
    ignoredColumns
  };
}

function readTemplateFile(filename: string, kind: ImportTemplateKind) {
  const limit = importFileLimitBytes(kind === "ingredients" ? "stash" : "recipe", ".csv");
  if (
    !path.isAbsolute(filename) ||
    path.extname(filename).toLowerCase() !== ".csv" ||
    fs.lstatSync(filename).isSymbolicLink()
  ) {
    throw csvImportError(1, "Invalid template file.");
  }
  const descriptor = fs.openSync(filename, "r");
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit)
      throw csvImportError(1, "Invalid template file size.");
    const buffer = Buffer.alloc(stat.size + 1);
    let read = 0;
    while (read < buffer.length) {
      const count = fs.readSync(descriptor, buffer, read, buffer.length - read, null);
      if (!count) break;
      read += count;
    }
    if (read !== stat.size) throw csvImportError(1, "Template file changed.");
    return buffer.subarray(0, read).toString("utf8");
  } finally {
    fs.closeSync(descriptor);
  }
}
export const parseTemplateIngredientsFile = (filename: string) =>
  parseTemplateIngredients(readTemplateFile(filename, "ingredients"));
export const parseTemplateRecipesFile = (filename: string) =>
  parseTemplateRecipes(readTemplateFile(filename, "recipes"));

/** Translate parser failures to bounded public codes, without returning file contents or paths. */
export function classifyTemplateParseError(error: unknown) {
  const parsed = parseUserError(error);
  return parsed?.params?.row === 1
    ? ("EXCHANGE_TEMPLATE_COLUMNS_INVALID" as const)
    : ("EXCHANGE_TEMPLATE_VALUES_INVALID" as const);
}
