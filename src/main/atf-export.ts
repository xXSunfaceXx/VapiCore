import { recipeExportSnapshots, recipeFlavorIdentity } from "./recipe-flavor-identity";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type {
  AtfCatalogRow,
  AtfFlavorStashExportOptions,
  IngredientRow,
  RecipeLineRow,
  RecipeRow
} from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { buildAtfFlavorUrlFromSlug } from "./atf-flavor-url";
import { atfFlavorSlugFromUrl, resolveAtfCatalogMatch } from "../shared/atf-identity";

export type AtfFlavorIdentity = {
  id: number;
  name: string;
  vendor: string;
  url: string;
};

export type AtfFlavorStashExportRow = {
  id: number;
  name: string;
  vendor: string;
  url: string;
  density: number;
  cost: number | null;
  volume: number | null;
  costPerML: number | null;
  stockLevel: number;
  location: string | null;
  isStashed: boolean;
};

export type AtfRecipeFlavorExportRow = {
  id: number | null;
  name: string;
  millipercent: number;
  url: string;
  vendor: string;
};

export type AtfRecipeExportRow = {
  id: number | null;
  name: string;
  url: string;
  description: string;
  imageUrl: string;
  createdAt: string;
  updatedAt: string;
  isPublished: boolean;
  isShared: boolean;
  isInProgress: boolean;
  isOriginal: boolean;
  recipeFlavors: AtfRecipeFlavorExportRow[];
};

type RecipeWithLines = {
  recipe: RecipeRow;
  lines: RecipeLineRow[];
};

type AtfFlavorIdentityResolver = (ingredient: IngredientRow) => AtfFlavorIdentity | null;

const ATF_STASH_IDENTITY_HEADERS = ["id", "name", "vendor", "url", "density"] as const;
const ATF_STASH_COST_HEADERS = ["cost", "volume", "costPerML"] as const;
const ATF_STASH_STOCK_HEADERS = ["stockLevel"] as const;
const ATF_STASH_METADATA_HEADERS = ["isStashed"] as const;

const DEFAULT_ATF_STASH_EXPORT_OPTIONS: AtfFlavorStashExportOptions = {
  includeStock: false,
  includeCosts: false
};

const resolveAtfStashHeaders = (
  options: AtfFlavorStashExportOptions
): Array<keyof AtfFlavorStashExportRow> => [
  ...ATF_STASH_IDENTITY_HEADERS,
  ...(options.includeCosts ? ATF_STASH_COST_HEADERS : []),
  ...(options.includeStock ? ATF_STASH_STOCK_HEADERS : []),
  ...(options.includeNotes ? ["location" as const] : []),
  ...ATF_STASH_METADATA_HEADERS
];

const ATF_RECIPE_HEADERS: Array<keyof AtfRecipeExportRow> = [
  "id",
  "name",
  "url",
  "description",
  "imageUrl",
  "createdAt",
  "updatedAt",
  "isPublished",
  "isShared",
  "isInProgress",
  "isOriginal",
  "recipeFlavors"
];

const parsePositiveInteger = (value: unknown): number | null => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) return null;
  return parsed;
};

const parseAtfFlavorId = (ingredientIdRaw: string): number | null => {
  const match = /^atf:(\d+)$/i.exec(String(ingredientIdRaw ?? "").trim());
  return match ? parsePositiveInteger(match[1]) : null;
};

const parseAtfRecipeId = (recipeIdRaw: string): number | null => {
  const match = /^(?:atf-recipe:)?(\d+)$/i.exec(String(recipeIdRaw ?? "").trim());
  return match ? parsePositiveInteger(match[1]) : null;
};

const publicFlavorUrl = (slug: string) => (slug ? buildAtfFlavorUrlFromSlug(slug) : "");

export const resolveAtfFlavorIdentity = (
  ingredient: IngredientRow,
  candidatesRaw: readonly AtfCatalogRow[]
): AtfFlavorIdentity | null => {
  const candidates = [...candidatesRaw];
  const idFromIngredient = parseAtfFlavorId(ingredient.id);
  const slugFromIngredient = atfFlavorSlugFromUrl(ingredient.url);
  const byId = idFromIngredient
    ? (candidates.find((candidate) => candidate.flavor_id === idFromIngredient) ?? null)
    : null;
  const bySlug = slugFromIngredient
    ? (candidates.find((candidate) => candidate.slug.trim().toLowerCase() === slugFromIngredient) ?? null)
    : null;
  const catalogMatch = idFromIngredient
    ? byId
    : slugFromIngredient
      ? bySlug
      : resolveAtfCatalogMatch(ingredient, candidates);
  const flavorId = idFromIngredient ?? parsePositiveInteger(catalogMatch?.flavor_id);
  if (flavorId === null) return null;

  const name = String(catalogMatch?.name ?? ingredient.name ?? "").trim();
  const vendor = String(
    catalogMatch?.vendor_abbr ?? catalogMatch?.vendor_name ?? ingredient.manufacturer ?? "ATF"
  ).trim();
  const catalogSlug = String(catalogMatch?.slug ?? "").trim();
  const url = publicFlavorUrl(catalogSlug || slugFromIngredient);
  if (!name) return null;
  return {
    id: flavorId,
    name,
    vendor: vendor || "ATF",
    url
  };
};

const nonNegativeNumber = (valueRaw: unknown, decimals: number): number => {
  const value = Number(valueRaw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return roundTo(value, decimals);
};

export const buildAtfFlavorStashExport = (
  ingredients: readonly IngredientRow[],
  resolveIdentity: AtfFlavorIdentityResolver
) => {
  const records: AtfFlavorStashExportRow[] = [];
  let skippedCount = 0;

  for (const ingredient of ingredients) {
    if (ingredient.kind !== "Flavor") continue;
    const identity = resolveIdentity(ingredient);
    if (!identity) {
      skippedCount += 1;
      continue;
    }
    const cost = ingredient.purchase_cost === null ? null : nonNegativeNumber(ingredient.purchase_cost, 2);
    const volume =
      ingredient.purchase_volume_ml === null ? null : nonNegativeNumber(ingredient.purchase_volume_ml, 3);
    const costPerML =
      ingredient.cost_per_ml !== null
        ? nonNegativeNumber(ingredient.cost_per_ml, 4)
        : cost !== null && volume !== null && volume > 0
          ? roundTo(cost / volume, 4)
          : null;
    records.push({
      id: identity.id,
      name: identity.name,
      vendor: identity.vendor,
      url: identity.url,
      density: nonNegativeNumber(ingredient.density_g_ml, 3),
      cost,
      volume,
      costPerML,
      stockLevel: nonNegativeNumber(ingredient.stock_ml, 3),
      location: String(ingredient.notes ?? "").trim() || null,
      isStashed: Number(ingredient.is_stashed ?? 0) === 1
    });
  }

  records.sort((left, right) => left.id - right.id);
  return { records, skippedCount };
};

const normalizeTimestamp = (valueRaw: string | null | undefined, fallbackIso: string): string => {
  const value = String(valueRaw ?? "").trim();
  if (!value) return fallbackIso;
  const sqliteUtc = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(" ", "T")}Z`
    : value;
  const timestamp = Date.parse(sqliteUtc);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : fallbackIso;
};

const extractAtfRecipeUrl = (notesRaw: string | null | undefined): string => {
  const match = String(notesRaw ?? "").match(
    /https:\/\/(?:www\.)?alltheflavors\.com\/recipe\/[^\s<>'"\])}]+/i
  );
  if (!match?.[0]) return "";
  try {
    const parsed = new URL(match[0]);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
};

const withConditioningTime = (notesRaw: string | null | undefined, steepDaysRaw: number | null): string => {
  const notes = String(notesRaw ?? "").trim();
  if (steepDaysRaw === null || !Number.isFinite(steepDaysRaw)) return notes;
  const days = Math.max(0, Math.trunc(steepDaysRaw));
  const existingDays = /^(conditioning[ \t]*time[ \t]*:[ \t]*)\d+(?:[.,]\d+)?(?=[ \t]*(?:days?|d|tage?)\b)/i;
  if (existingDays.test(notes)) return notes.replace(existingDays, (_, prefix: string) => prefix + days);
  const conditioningLine = `Conditioning Time: ${days} Days`;
  return notes ? `${conditioningLine}\n${notes}` : conditioningLine;
};

export const buildAtfRecipeExport = (
  recipesWithLines: readonly RecipeWithLines[],
  ingredientsById: ReadonlyMap<string, IngredientRow>,
  resolveIdentity: AtfFlavorIdentityResolver,
  exportedAtRaw = new Date().toISOString()
) => {
  const exportedAt = normalizeTimestamp(exportedAtRaw, new Date().toISOString());
  const records: AtfRecipeExportRow[] = [];
  let skippedCount = 0;
  let unresolvedFlavorCount = 0;

  const lookup = { getIngredient: (id: string) => ingredientsById.get(id) };
  for (const detail of recipesWithLines) {
    const recipe = detail.recipe;
    if (Number(recipe.is_premix ?? 0) === 1) continue;
    const snapshots = recipeExportSnapshots(recipe.payload_json);
    const recipeFlavors: AtfRecipeFlavorExportRow[] = [];

    for (const line of [...detail.lines].sort((left, right) => (left.line_no ?? 0) - (right.line_no ?? 0))) {
      const flavor = recipeFlavorIdentity(lookup, line, snapshots.get(line.ingredient_id));
      if (!flavor) continue;
      const current = ingredientsById.get(line.ingredient_id);
      const ingredient = current?.kind === "Flavor" ? current : null;
      const name = flavor.name;
      const manufacturer = flavor.manufacturer.trim() || "ATF";
      const identity = ingredient ? resolveIdentity(ingredient) : null;
      const fallbackAtfId = parseAtfFlavorId(line.ingredient_id);
      const flavorId = identity?.id ?? fallbackAtfId;
      const milliPercent = Math.round(Number(line.percent) * 1000);
      if (!Number.isFinite(milliPercent) || milliPercent <= 0) continue;
      if (flavorId === null) unresolvedFlavorCount += 1;
      recipeFlavors.push({
        id: flavorId,
        name: identity?.name ?? name,
        millipercent: milliPercent,
        url: identity?.url ?? publicFlavorUrl(atfFlavorSlugFromUrl(ingredient?.url)),
        vendor: identity?.vendor ?? manufacturer
      });
    }

    if (recipeFlavors.length === 0) {
      skippedCount += 1;
      continue;
    }
    const updatedAt = normalizeTimestamp(recipe.updated_at, exportedAt);
    records.push({
      id: parseAtfRecipeId(recipe.id),
      name: String(recipe.name ?? "").trim() || "Recipe",
      url: extractAtfRecipeUrl(recipe.notes),
      description: withConditioningTime(recipe.notes, recipe.steep_days),
      imageUrl: "",
      createdAt: updatedAt,
      updatedAt,
      isPublished: false,
      isShared: false,
      isInProgress: true,
      isOriginal: true,
      recipeFlavors
    });
  }

  records.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }));
  return { records, skippedCount, unresolvedFlavorCount };
};

const encodeCsvCell = (value: unknown): string => {
  const normalized =
    value === null || value === undefined ? "" : typeof value === "boolean" ? String(value) : String(value);
  return /[",\r\n]/.test(normalized) ? `"${normalized.replaceAll('"', '""')}"` : normalized;
};

const serializeCsvRows = (headers: readonly string[], rows: readonly unknown[][]): string => {
  return (
    [headers.map(encodeCsvCell).join(","), ...rows.map((row) => row.map(encodeCsvCell).join(","))].join(
      "\n"
    ) + "\n"
  );
};

export const serializeAtfFlavorStashJson = (
  records: readonly AtfFlavorStashExportRow[],
  options: AtfFlavorStashExportOptions = DEFAULT_ATF_STASH_EXPORT_OPTIONS
): string => {
  const headers = resolveAtfStashHeaders(options);
  const projectedRecords = records.map((record) =>
    Object.fromEntries(headers.map((header) => [header, record[header]]))
  );
  return `${JSON.stringify(projectedRecords, null, 2)}\n`;
};

export const serializeAtfFlavorStashCsv = (
  records: readonly AtfFlavorStashExportRow[],
  options: AtfFlavorStashExportOptions = DEFAULT_ATF_STASH_EXPORT_OPTIONS
): string => {
  const headers = resolveAtfStashHeaders(options);
  return serializeCsvRows(
    headers,
    records.map((record) => headers.map((header) => record[header]))
  );
};

export const serializeAtfRecipesJson = (records: readonly AtfRecipeExportRow[]): string =>
  `${JSON.stringify(records, null, 2)}\n`;

export const serializeAtfRecipesCsv = (records: readonly AtfRecipeExportRow[]): string =>
  serializeCsvRows(
    ATF_RECIPE_HEADERS,
    records.map((record) =>
      ATF_RECIPE_HEADERS.map((header) => {
        if (header !== "recipeFlavors") return record[header];
        return `[${record.recipeFlavors.map((flavor) => JSON.stringify(flavor)).join("\n")}]`;
      })
    )
  );

const timestampForFileName = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "_",
    pad(date.getHours()),
    "-",
    pad(date.getMinutes()),
    "-",
    pad(date.getSeconds())
  ].join("");
};

type ExportFile = { name: string; identity: fs.Stats };

function removeOwnedFiles(files: ExportFile[]) {
  for (const { name, identity } of files) {
    const current = fs.lstatSync(name, { throwIfNoEntry: false });
    if (current?.isFile() && current.dev === identity.dev && current.ino === identity.ino)
      fs.unlinkSync(name);
  }
}

async function writeNewFile(name: string, data: string, owned: ExportFile[]) {
  const handle = await fs.promises.open(name, "wx", 0o600);
  try {
    const file = { name, identity: await handle.stat() };
    owned.push(file);
    await handle.writeFile(data, "utf8");
    await handle.sync();
    return file;
  } finally {
    await handle.close();
  }
}

async function publishNewFile(source: ExportFile, name: string, data: string, owned: ExportFile[]) {
  try {
    // Unlike rename, creating a link never replaces an existing destination.
    await fs.promises.link(source.name, name);
    const linked = fs.lstatSync(name);
    if (!linked.isFile() || linked.dev !== source.identity.dev || linked.ino !== source.identity.ino)
      throw new Error("ATF export: target changed during publication.");
    owned.push({ name, identity: source.identity });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!code || !["EPERM", "EACCES", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "EINVAL"].includes(code))
      throw error;
    // FAT and some network shares cannot create hard links.
    await writeNewFile(name, data, owned);
  }
}

export const writeAtfExportPair = async (input: {
  directoryPath: string;
  fileNamePrefix: string;
  json: string;
  csv: string;
  exportedAt?: Date;
}): Promise<{ jsonPath: string; csvPath: string }> => {
  const directory = path.resolve(input.directoryPath);
  if (!["ATF-recipes", "ATF-flavorStash"].includes(input.fileNamePrefix))
    throw new Error("Invalid ATF export prefix.");
  await fs.promises.mkdir(directory, { recursive: true });
  const base = path.join(
    directory,
    input.fileNamePrefix + "-" + timestampForFileName(input.exportedAt ?? new Date())
  );
  const temporary = path.join(directory, ".vapicore-" + randomUUID());
  const staged: ExportFile[] = [];
  try {
    const json = await writeNewFile(temporary + ".json.tmp", input.json, staged);
    const csv = await writeNewFile(temporary + ".csv.tmp", input.csv, staged);
    for (let suffix = 1; suffix <= 999; suffix++) {
      const prefix = suffix === 1 ? base : base + "-" + suffix;
      const jsonPath = prefix + ".json",
        csvPath = prefix + ".csv";
      const published: ExportFile[] = [];
      try {
        await publishNewFile(json, jsonPath, input.json, published);
        await publishNewFile(csv, csvPath, input.csv, published);
        return { jsonPath, csvPath };
      } catch (error) {
        removeOwnedFiles(published);
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    throw new Error("ATF export: no free target file name could be allocated.");
  } finally {
    removeOwnedFiles(staged);
  }
};
