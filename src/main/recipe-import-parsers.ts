import { createHash } from "node:crypto";
import { assertImportRowLimit, MAX_RECIPE_IMPORT_ROWS } from "./import-limits";
import {
  parseRecipeExportPayload,
  recipeArchivePayloadSchema,
  recipeExportPayloadSchema,
  recipeSharePayloadSchema,
  type RecipeExportPayload,
  type RecipeFileImportResult,
  type RecipeImportPayload
} from "../shared/contracts/recipe-exchange";
import { decodeHtmlEntities, normalizeCsvHeaderKey, parseCsvTable, readCsvCell } from "../shared/utils/csv";
import { sanitizeFileSegment } from "../shared/utils/file";
import { roundTo } from "../shared/utils/math";
import {
  normalizeManufacturerIdentityKey as normalizeManufacturerKey,
  normalizeManufacturerIdentityLabel as normalizeManufacturerLabel
} from "../shared/manufacturer";
import { normalizeIdentityText as normalizeFlavorNameKey } from "../shared/utils/text-normalize";
import { parseElrRecipeText } from "./elr-recipe-parser";
import { createImportKindMismatchError } from "../shared/import-kind-mismatch";
import { classifyCsvImportDocument, classifyJsonImportDocument } from "./import-document-kind";

type ExternalRecipeFlavor = {
  ingredientId: string;
  manufacturer: string;
  name: string;
  percent: number;
};

const parseNumberOrNull = (value: unknown) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  const normalized = text.replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

const buildExternalIngredientId = (
  source: "atf" | "elr" | "vcc",
  manufacturerRaw: string,
  nameRaw: string,
  sourceFlavorId?: string | number | null
) => {
  const sourceId = String(sourceFlavorId ?? "").trim();
  if (source === "atf" && /^\d+$/.test(sourceId)) {
    return `atf:${sourceId}`;
  }
  if (source === "vcc" && /^\d+$/.test(sourceId) && sourceId !== "0") {
    return `ext:vcc:${sourceId}`;
  }
  const vendorKey = normalizeManufacturerKey(manufacturerRaw) || "vendor";
  const nameKey = normalizeFlavorNameKey(nameRaw) || "flavor";
  return `ext:${source}-recipe:${vendorKey}::${nameKey}`;
};

const parseAtfMilliPercent = (valueRaw: unknown) => {
  const milliPercent = parseNumberOrNull(valueRaw);
  if (milliPercent === null || milliPercent <= 0) return 0;
  return milliPercent / 1000;
};

const collapseRecipeFilePayloads = (payloads: RecipeImportPayload[]): RecipeFileImportResult =>
  payloads.length === 1 ? payloads[0]! : payloads;

const buildImportedRecipePayload = (input: {
  id: string;
  name: string;
  isPreMix?: boolean;
  steepDays?: number | null;
  tags?: string[];
  notes?: string | null;
  lines: ExternalRecipeFlavor[];
}) => {
  const totalMl = 100;
  return parseRecipeExportPayload(
    {
      formatVersion: 1,
      appVersion: "external-import",
      exportedAt: new Date().toISOString(),
      recipe: {
        id: input.id,
        name: input.name.trim() || "Imported recipe",
        isPreMix: input.isPreMix === true,
        steepDays:
          input.steepDays !== null && input.steepDays !== undefined && Number.isFinite(input.steepDays)
            ? Math.max(0, Math.trunc(input.steepDays))
            : null,
        tags: (input.tags ?? []).filter((value) => String(value ?? "").trim().length > 0),
        notes: input.notes ?? null
      },
      target: {},
      lines: input.lines.map((line, index) => {
        const percent = Math.max(0, Number(line.percent ?? 0));
        const ml = roundTo((totalMl * percent) / 100, 6);
        const grams = roundTo(ml * 1.04, 6);
        return {
          index,
          ingredientId: line.ingredientId,
          kind: "Flavor",
          manufacturer: line.manufacturer,
          name: line.name,
          percent,
          nicMgPerMl: 0,
          pgPct: percent,
          vgPct: 0,
          ml,
          grams
        };
      })
    },
    "External recipe import"
  );
};

export const importElrRecipeFromText = (rawText: string): RecipeExportPayload => {
  const parsed = parseElrRecipeText(rawText);
  assertImportRowLimit(parsed.lines.length, "ELR recipe flavors", MAX_RECIPE_IMPORT_ROWS);
  const lines = parsed.lines.map((line) => {
    const manufacturer =
      normalizeManufacturerLabel(line.manufacturer) || line.manufacturer.trim().toUpperCase();
    return {
      ingredientId: buildExternalIngredientId("elr", manufacturer, line.name),
      manufacturer,
      name: line.name,
      percent: line.percent
    } satisfies ExternalRecipeFlavor;
  });
  const identitySeed = JSON.stringify({
    name: parsed.name,
    lines: lines.map((line) => [line.manufacturer, line.name, line.percent])
  });
  const fallbackId = createHash("sha256").update(identitySeed).digest("hex").slice(0, 20);
  return buildImportedRecipePayload({
    id: `elr-recipe:${parsed.recipeId ?? fallbackId}`,
    name: parsed.name,
    notes: parsed.canonicalUrl,
    lines
  });
};

const ATF_STEEP_DAY_FIELD_KEYS = new Set([
  "conditioningdays",
  "conditioningtime",
  "ripeningdays",
  "ripeningtime",
  "steepdays",
  "steepingdays",
  "steeptime"
]);

const normalizeAtfSteepDays = (raw: unknown): number | null => {
  const direct = parseNumberOrNull(raw);
  if (direct !== null && Number.isFinite(direct)) {
    return Math.max(0, Math.trunc(direct));
  }
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const daysMatch = /(\d+(?:[.,]\d+)?)\s*(?:days?|d|tage?|tag)\b/i.exec(text);
  if (!daysMatch) return null;
  const parsed = Number(String(daysMatch[1] ?? "").replace(",", "."));
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null;
};

const extractAtfSteepDaysFromDescription = (descriptionRaw: unknown): number | null => {
  const description = String(descriptionRaw ?? "").trim();
  if (!description) return null;
  const match =
    /(?:conditioning\s*time|steep(?:ing)?\s*time|ripening\s*time|reifezeit)\s*(?::|=|-)?\s*(\d+(?:[.,]\d+)?)\s*(?:days?|d|tage?|tag)\b/i.exec(
      description
    );
  return match ? normalizeAtfSteepDays(`${match[1]} days`) : null;
};

const resolveAtfSteepDays = (recordRaw: object, descriptionRaw: unknown): number | null => {
  for (const [key, value] of Object.entries(recordRaw)) {
    if (!ATF_STEEP_DAY_FIELD_KEYS.has(normalizeCsvHeaderKey(key))) continue;
    const parsed = normalizeAtfSteepDays(value);
    if (parsed !== null) return parsed;
  }
  return extractAtfSteepDaysFromDescription(descriptionRaw);
};

const parseAtfFileFlavors = (flavors: readonly Record<string, unknown>[]) => {
  assertImportRowLimit(flavors.length, "ATF recipe flavors", MAX_RECIPE_IMPORT_ROWS);
  return flavors
    .map((line) => {
      const manufacturerRaw = String(line.vendor ?? "").trim();
      const manufacturer = normalizeManufacturerLabel(manufacturerRaw) || manufacturerRaw || "ATF";
      const name = String(line.name ?? "").trim();
      const sourceId = String(line.id ?? "").trim();
      const percent = parseAtfMilliPercent(line.millipercent);
      if (!name || percent <= 0) return null;
      return {
        ingredientId: buildExternalIngredientId("atf", manufacturer, name, sourceId),
        manufacturer,
        name,
        percent
      } satisfies ExternalRecipeFlavor;
    })
    .filter((line): line is ExternalRecipeFlavor => Boolean(line));
};

const parseAtfRecipeJsonEntry = (recipeRaw: object): RecipeExportPayload => {
  const recipe = recipeRaw as {
    id?: unknown;
    name?: unknown;
    description?: unknown;
    recipeFlavors?: Record<string, unknown>[];
  };
  const lines = parseAtfFileFlavors(recipe.recipeFlavors ?? []);
  if (lines.length === 0) {
    throw new Error(
      `ATF recipe file: no flavor rows found for '${String(recipe.name ?? "").trim() || "recipe"}'.`
    );
  }
  return buildImportedRecipePayload({
    id: `atf-recipe:${String(recipe.id ?? "").trim() || sanitizeFileSegment(String(recipe.name ?? "recipe"))}`,
    name: String(recipe.name ?? "").trim(),
    steepDays: resolveAtfSteepDays(recipeRaw, recipe.description),
    notes: String(recipe.description ?? "").trim() || null,
    lines
  });
};

const parseAtfRecipeJson = (parsed: unknown): RecipeFileImportResult => {
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  assertImportRowLimit(rows.length, "ATF recipe JSON", MAX_RECIPE_IMPORT_ROWS);
  const recipes = rows.filter(
    (row) =>
      row && typeof row === "object" && Array.isArray((row as { recipeFlavors?: unknown[] }).recipeFlavors)
  );
  if (recipes.length === 0) {
    throw new Error("ATF recipe file: no recipe payload found.");
  }
  return collapseRecipeFilePayloads(recipes.map((recipe) => parseAtfRecipeJsonEntry(recipe as object)));
};

const pickAtfVendorLabel = (vendorRaw: unknown) => {
  if (typeof vendorRaw === "string") {
    const normalized = normalizeManufacturerLabel(vendorRaw);
    return normalized || vendorRaw.trim() || "ATF";
  }
  if (vendorRaw && typeof vendorRaw === "object") {
    const record = vendorRaw as { abbreviation?: unknown; name?: unknown };
    const abbrRaw = String(record.abbreviation ?? "").trim();
    const nameRaw = String(record.name ?? "").trim();
    const abbr = normalizeManufacturerLabel(abbrRaw) || abbrRaw;
    const name = normalizeManufacturerLabel(nameRaw) || nameRaw;
    return abbr || name || "ATF";
  }
  return "ATF";
};

const parseAtfRecipeFlavorsCell = (valueRaw: string) => {
  const raw = valueRaw.trim();
  if (!raw) return [] as Array<Record<string, unknown>>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed as Array<Record<string, unknown>>;
  } catch {
    // ATF's CSV export uses a bracketed list without commas between line objects.
  }
  const unwrapped = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
  const lines = unwrapped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/,$/, ""));
  if (lines.length === 0) return [] as Array<Record<string, unknown>>;
  try {
    return JSON.parse(`[${lines.join(",")}]`) as Array<Record<string, unknown>>;
  } catch {
    throw new Error("ATF recipe CSV: failed to parse recipeFlavors.");
  }
};

const parseAtfRecipeCsv = (raw: string): RecipeFileImportResult => {
  const table = parseCsvTable(raw, ",");
  assertImportRowLimit(Math.max(0, table.length - 1), "ATF recipe CSV", MAX_RECIPE_IMPORT_ROWS);
  if (table.length < 2) {
    throw new Error("ATF recipe CSV is empty.");
  }
  const header = table[0]!.map((value) => normalizeCsvHeaderKey(value));
  const col = (key: string) => header.findIndex((value) => value === key);
  const idxId = col("id");
  const idxName = col("name");
  const idxDescription = col("description");
  const idxRecipeFlavors = col("recipeflavors");
  if (idxName < 0 || idxRecipeFlavors < 0) {
    throw new Error("ATF recipe CSV: missing 'name' or 'recipeFlavors' column.");
  }
  const payloads = table.slice(1).map((row) => {
    const lines = parseAtfFileFlavors(parseAtfRecipeFlavorsCell(readCsvCell(row, idxRecipeFlavors)));
    const recipeName = readCsvCell(row, idxName).trim();
    const description = readCsvCell(row, idxDescription).trim();
    const steepDayRecord = Object.fromEntries(
      header.flatMap((key, index) =>
        ATF_STEEP_DAY_FIELD_KEYS.has(key) ? ([[key, readCsvCell(row, index)]] as const) : []
      )
    );
    if (lines.length === 0) {
      throw new Error(`ATF recipe CSV: no flavor rows found for '${recipeName || "recipe"}'.`);
    }
    return buildImportedRecipePayload({
      id: `atf-recipe:${readCsvCell(row, idxId).trim() || sanitizeFileSegment(recipeName)}`,
      name: recipeName,
      steepDays: resolveAtfSteepDays(steepDayRecord, description),
      notes: description || null,
      lines
    });
  });
  return collapseRecipeFilePayloads(payloads);
};

const parseVccFlavorLines = (valueRaw: string) => {
  return valueRaw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(",").map((part) => decodeHtmlEntities(part).trim());
      if (parts.length < 3) return null;
      const percent = parseNumberOrNull(parts[parts.length - 1]);
      const sourceId = String(parts[0] ?? "").trim();
      const middle = parts.slice(1, -1);
      const name = String(middle[0] ?? "").trim();
      const manufacturerRaw = middle.slice(1).join(", ").trim();
      const manufacturer = normalizeManufacturerLabel(manufacturerRaw) || manufacturerRaw || "VCC";
      if (!name || percent === null || percent <= 0) return null;
      return {
        ingredientId: buildExternalIngredientId("vcc", manufacturer, name, sourceId),
        manufacturer,
        name,
        percent
      } satisfies ExternalRecipeFlavor;
    })
    .filter((line): line is ExternalRecipeFlavor => Boolean(line));
};

const detectCsvDelimiter = (raw: string, options: string[]) => {
  let bestDelimiter = options[0] ?? ",";
  let bestWidth = -1;
  for (const delimiter of options) {
    const width = parseCsvTable(raw, delimiter)[0]?.length ?? 0;
    if (width > bestWidth) {
      bestWidth = width;
      bestDelimiter = delimiter;
    }
  }
  return bestDelimiter;
};

const parseVccRecipeCsv = (raw: string): RecipeFileImportResult => {
  const firstBreak = raw.search(/\r?\n/);
  if (firstBreak < 0) {
    throw new Error("VCC recipe CSV is empty.");
  }
  const breakLength = raw[firstBreak] === "\r" && raw[firstBreak + 1] === "\n" ? 2 : 1;
  const headerLine = raw.slice(0, firstBreak);
  const bodyRaw = raw.slice(firstBreak + breakLength);
  const headerDelimiter = detectCsvDelimiter(headerLine, [",", ";"]);
  const rowDelimiter = detectCsvDelimiter(bodyRaw, [";", ","]);
  const header = (parseCsvTable(headerLine, headerDelimiter)[0] ?? []).map((value) =>
    normalizeCsvHeaderKey(value)
  );
  const rows = parseCsvTable(bodyRaw, rowDelimiter);
  assertImportRowLimit(rows.length, "VCC recipe CSV", MAX_RECIPE_IMPORT_ROWS);
  if (rows.length === 0) {
    throw new Error("VCC recipe CSV is empty.");
  }
  const col = (key: string) => header.findIndex((value) => value === key);
  const idxRecipeId = col("recipeid");
  const idxName = col("recipename");
  const idxFlavors = col("flavours");
  const idxNotes = col("notes");
  const idxDescription = col("description");
  const idxSteepTime = col("steeptime");
  const idxProfile = col("profile");
  if (idxName < 0 || idxFlavors < 0) {
    throw new Error("VCC recipe CSV: missing 'Recipe Name' or 'Flavours' column.");
  }
  const payloads = rows.map((row) => {
    const lines = parseVccFlavorLines(readCsvCell(row, idxFlavors));
    const recipeName = readCsvCell(row, idxName).trim();
    if (lines.length === 0) {
      throw new Error(`VCC recipe CSV: no flavor rows found for '${recipeName || "recipe"}'.`);
    }
    let tags: string[] = [];
    const profileRaw = readCsvCell(row, idxProfile).trim();
    if (profileRaw) {
      try {
        const parsed = JSON.parse(profileRaw) as unknown;
        tags = Array.isArray(parsed) ? parsed.map((entry) => String(entry ?? "").trim()).filter(Boolean) : [];
      } catch {
        tags = [];
      }
    }
    const notes =
      [readCsvCell(row, idxDescription).trim(), readCsvCell(row, idxNotes).trim()]
        .filter(Boolean)
        .join("\n\n") || null;
    return buildImportedRecipePayload({
      id: `vcc-recipe:${readCsvCell(row, idxRecipeId).trim() || sanitizeFileSegment(recipeName)}`,
      name: recipeName,
      steepDays: parseNumberOrNull(readCsvCell(row, idxSteepTime)),
      tags,
      notes,
      lines
    });
  });
  return collapseRecipeFilePayloads(payloads);
};

export const parseAtfRecipeResponse = (body: unknown, slug: string): RecipeExportPayload => {
  const data = (body as { data?: { recipe?: unknown } })?.data?.recipe;
  if (!data || typeof data !== "object") {
    throw new Error("ATF recipe import failed: recipe not found or not accessible.");
  }

  const recipe = data as {
    id?: unknown;
    name?: unknown;
    description?: unknown;
    steepDays?: unknown;
    RecipeFlavor?: Array<{
      id?: unknown;
      millipercent?: unknown;
      percent?: unknown;
      Flavor?: { id?: unknown; name?: unknown; Vendor?: { abbreviation?: unknown; name?: unknown } };
    }>;
  };

  const recipeName = String(recipe.name ?? "").trim();
  if (!recipeName) {
    throw new Error("ATF recipe import failed: recipe has no name.");
  }

  const lines = (recipe.RecipeFlavor ?? [])
    .map((line) => {
      const flavor = line.Flavor;
      const flavorName = String(flavor?.name ?? "").trim();
      if (!flavorName) return null;
      const vendorRaw = flavor?.Vendor;
      const manufacturer = pickAtfVendorLabel(vendorRaw);
      const sourceId = String(flavor?.id ?? "").trim();
      const percent = parseNumberOrNull(line.percent) ?? parseAtfMilliPercent(line.millipercent);
      if (!Number.isFinite(percent) || percent <= 0) return null;
      return {
        ingredientId: buildExternalIngredientId("atf", manufacturer, flavorName, sourceId),
        manufacturer,
        name: flavorName,
        percent
      } satisfies ExternalRecipeFlavor;
    })
    .filter((line): line is ExternalRecipeFlavor => Boolean(line));

  if (lines.length === 0) {
    throw new Error("ATF recipe import failed: recipe has no flavor entries.");
  }

  const recipeIdRaw = parseNumberOrNull(recipe.id);
  const recipeId = recipeIdRaw !== null && recipeIdRaw > 0 ? String(Math.trunc(recipeIdRaw)) : slug;
  const notes = String(recipe.description ?? "").trim() || null;

  return buildImportedRecipePayload({
    id: `atf-recipe:${recipeId}`,
    name: recipeName,
    steepDays: normalizeAtfSteepDays(recipe.steepDays),
    notes,
    lines
  });
};

export function parseRecipeImportText(raw: string, extension: string): RecipeFileImportResult {
  const ext = extension.toLowerCase();
  if (ext === ".csv") {
    if (classifyCsvImportDocument(raw) === "ingredients") {
      throw createImportKindMismatchError("recipe", "ingredients");
    }
    const firstLine = raw.split(/\r?\n/, 1)[0] ?? "";
    const normalizedHeader = normalizeCsvHeaderKey(firstLine);
    if (normalizedHeader.includes("recipeflavors")) {
      return parseAtfRecipeCsv(raw);
    }
    if (normalizedHeader.includes("recipename") && normalizedHeader.includes("flavours")) {
      return parseVccRecipeCsv(raw);
    }
    throw new Error("Recipe import file: unknown CSV format.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("Recipe import file: invalid JSON.");
  }

  if (classifyJsonImportDocument(parsed) === "ingredients") {
    throw createImportKindMismatchError("recipe", "ingredients");
  }

  const shareResult = recipeSharePayloadSchema.safeParse(parsed);
  if (shareResult.success) {
    return shareResult.data;
  }

  const archiveResult = recipeArchivePayloadSchema.safeParse(parsed);
  if (archiveResult.success) {
    return archiveResult.data;
  }

  const nativeResult = recipeExportPayloadSchema.safeParse(parsed);
  if (nativeResult.success) {
    return nativeResult.data;
  }

  const looksLikeAtfRecipe = Array.isArray(parsed)
    ? parsed.some(
        (row) =>
          row &&
          typeof row === "object" &&
          Array.isArray((row as { recipeFlavors?: unknown[] }).recipeFlavors)
      )
    : Boolean(
        parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { recipeFlavors?: unknown[] }).recipeFlavors)
      );
  if (looksLikeAtfRecipe) {
    return parseAtfRecipeJson(parsed);
  }

  throw new Error("Recipe import file: unknown JSON format.");
}
