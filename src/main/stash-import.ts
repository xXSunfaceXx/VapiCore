import { readBoundedFile } from "./bounded-file";
import path from "path";
import type { IngredientRow } from "./db";
import { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "../shared/constants";
import {
  decodeHtmlEntities,
  normalizeCsvHeaderKey,
  parseCsvTable,
  readCsvCell,
  splitCsvRecords
} from "../shared/utils/csv";
import { csvImportError } from "../shared/utils/csv";
import { encodeUserError } from "../shared/user-error";
import { densityFromCarrier, roundTo } from "../shared/utils/math";
import { normalizeIdentityText, normalizeTextSlug } from "../shared/utils/text-normalize";
import { canonicalFlavorKey } from "../shared/flavor-identity";
import { inferCarrierFromNameAndUrl, inferKindFromName, parseNicStrengthFromName } from "./import-inference";
import { assertImportRowLimit, importFileLimitBytes } from "./import-limits";
import { normalizeManufacturerIdentityKey, normalizeManufacturerIdentityLabel } from "../shared/manufacturer";
import { createImportKindMismatchError } from "../shared/import-kind-mismatch";
import { classifyCsvImportDocument, classifyJsonImportDocument } from "./import-document-kind";

export const normalizeManufacturerKey = (value: string) => {
  return normalizeManufacturerIdentityKey(value);
};

export const normalizeManufacturerLabel = (value: string) => {
  return normalizeManufacturerIdentityLabel(value);
};

export const normalizeFlavorNameKey = normalizeIdentityText;
export { canonicalFlavorKey };

type AtfFlavorStashItem = {
  id?: number | string | null;
  name?: string | null;
  vendor?: string | null;
  url?: string | null;
  density?: number | string | null;
  cost?: number | string | null;
  volume?: number | string | null;
  costPerML?: number | string | null;
  stockLevel?: number | string | null;
  location?: string | null;
  isStashed?: boolean | null;
};

type ElrFlavorStashItem = Record<string, unknown>;

export type ImportFlavorCandidate = {
  source: "ATF" | "ELR" | "VCC";
  sourceId: string | null;
  name: string;
  manufacturer: string;
  url: string | null;
  density_g_ml: number | null;
  purchase_cost: number | null;
  purchase_volume_ml: number | null;
  cost_per_ml: number | null;
  stock_ml: number | null;
  notes: string | null;
  is_stashed: number;
};

const computeCostPerMl = (
  purchaseCost: number | null,
  purchaseVolume: number | null,
  explicitCostPerMl: number | null
) => {
  if (explicitCostPerMl !== null) return explicitCostPerMl;
  if (purchaseCost !== null && purchaseVolume !== null && purchaseVolume > 0) {
    return purchaseCost / purchaseVolume;
  }
  return null;
};

const buildElrCandidate = (input: {
  source?: "ELR" | "VCC";
  sourceId: string;
  name: string;
  manufacturer: string;
  url: string | null;
  density: number | null;
  purchaseCost: number | null;
  purchaseVolume: number | null;
  costPerMl: number | null;
  stockMl: number | null;
  notes: string | null;
}): ImportFlavorCandidate => {
  return {
    source: input.source ?? "ELR",
    sourceId: input.sourceId,
    name: input.name,
    manufacturer: input.manufacturer,
    url: input.url,
    density_g_ml: input.density !== null && input.density > 0 ? roundTo(input.density, 3) : null,
    purchase_cost: input.purchaseCost !== null ? roundTo(input.purchaseCost, 2) : null,
    purchase_volume_ml: input.purchaseVolume !== null ? roundTo(input.purchaseVolume, 3) : null,
    cost_per_ml: input.costPerMl !== null ? roundTo(input.costPerMl, 4) : null,
    stock_ml: input.stockMl !== null ? roundTo(input.stockMl, 3) : null,
    notes: input.notes,
    is_stashed: 1
  };
};

const dispatchByFileExt = <T>(
  filePath: string,
  handlers: {
    csv: () => T;
    fallback: () => T;
  }
) => {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".csv") return handlers.csv();
  return handlers.fallback();
};

const numOrNull = (value: unknown, source: string, row: number, field: string): number | null => {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  const number = typeof value === "string" ? Number(value.replace(",", ".")) : value;
  if (typeof number !== "number" || !Number.isFinite(number) || number < 0) {
    throw new Error(
      `${source} record ${row}, ${field}: expected a finite, non-negative number. ${encodeUserError({ code: "IMPORT_FIELD_INVALID", params: { row, field } })}`
    );
  }
  return number;
};

const toText = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const parseBooleanish = (value: unknown): boolean | null => {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  if (["1", "true", "yes", "y", "ja"].includes(normalized)) return true;
  if (["0", "false", "no", "n", "nein"].includes(normalized)) return false;
  return null;
};

const buildIdSlug = (value: string) => normalizeTextSlug(value) || "item";

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const pickText = (record: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
};

const pickNumber = (record: Record<string, unknown>, keys: string[], row: number) => {
  for (const key of keys) {
    const parsed = numOrNull(record[key], "ELR", row, key);
    if (parsed !== null) return parsed;
  }
  return null;
};

const parseElrRootArray = (parsed: unknown): unknown[] => {
  if (Array.isArray(parsed)) return parsed;
  const rec = asRecord(parsed);
  if (!rec) {
    throw new Error("ELR JSON is not an array/object.");
  }
  const directCandidates = [rec.flavors, rec.flavour, rec.ingredients, rec.items, rec.data, rec.stash];
  for (const candidate of directCandidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  const values = Object.values(rec);
  if (values.length > 0 && values.every((item) => asRecord(item) !== null)) {
    return values;
  }
  throw new Error("ELR JSON does not contain a recognizable ingredient list.");
};

const flattenElrEntry = (entry: ElrFlavorStashItem): Record<string, unknown> => {
  const nestedCandidates = [
    asRecord(entry.flavor),
    asRecord(entry.flavour),
    asRecord(entry.ingredient),
    asRecord(entry.item),
    asRecord(entry.data)
  ].filter((v): v is Record<string, unknown> => Boolean(v));
  if (nestedCandidates.length === 0) return entry;
  return nestedCandidates.reduce<Record<string, unknown>>((acc, nested) => ({ ...acc, ...nested }), {
    ...entry
  });
};

const atfItemToIngredientRow = (
  item: AtfFlavorStashItem,
  index: number,
  recordNumber = index + 1
): IngredientRow | null => {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const name = toText(item.name);
  if (!name) return null;

  const manufacturer = normalizeManufacturerLabel(toText(item.vendor)) || "ATF";
  const rawId = item.id ?? null;
  const idPart =
    rawId !== null && rawId !== undefined && String(rawId).trim() !== ""
      ? String(rawId).trim()
      : `${buildIdSlug(manufacturer)}-${buildIdSlug(name)}-${index + 1}`;
  const id = `atf:${idPart}`;

  const kind = inferKindFromName(name) as IngredientRow["kind"];

  const url = toText(item.url) || null;
  const inferred = inferCarrierFromNameAndUrl(name, url);
  const carrier = kind === "VG" ? "VG" : kind === "PG" ? "PG" : inferred.carrier;
  const pg_pct = kind === "VG" ? 0 : kind === "PG" ? 100 : inferred.pg_pct;
  const vg_pct = kind === "VG" ? 100 : kind === "PG" ? 0 : inferred.vg_pct;

  const numeric = (value: unknown, field: string) => numOrNull(value, "ATF", recordNumber, field);
  const densityRaw = numeric(item.density, "density");
  const fallbackDensity = densityFromCarrier(pg_pct, vg_pct, PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML);
  const density =
    densityRaw !== null && densityRaw > 0 ? roundTo(densityRaw, 3) : roundTo(fallbackDensity, 3);

  const purchaseCostNum = numeric(item.cost, "cost");
  const purchaseVolumeNum = numeric(item.volume, "volume");
  const costPerMlNum = numeric(item.costPerML, "costPerML");
  const purchase_cost = purchaseCostNum !== null ? roundTo(purchaseCostNum, 2) : null;
  const purchase_volume_ml = purchaseVolumeNum !== null ? roundTo(purchaseVolumeNum, 3) : null;
  const computedCostPerMl =
    costPerMlNum !== null
      ? costPerMlNum
      : purchaseCostNum !== null && purchaseVolumeNum !== null && purchaseVolumeNum > 0
        ? purchaseCostNum / purchaseVolumeNum
        : null;
  const cost_per_ml = computedCostPerMl !== null ? roundTo(computedCostPerMl, 4) : null;

  const stockLevelNum = numeric(item.stockLevel, "stockLevel");
  const stock_ml = stockLevelNum !== null ? roundTo(stockLevelNum, 3) : null;
  const notes = toText(item.location) || null;
  const nic_strength_mg_ml = kind === "Nicotine" ? parseNicStrengthFromName(name) : null;

  return {
    id,
    name,
    manufacturer,
    kind,
    carrier,
    pg_pct,
    vg_pct,
    nic_strength_mg_ml,
    density_g_ml: density,
    user_single_pct: null,
    user_recommended_pct: null,
    user_max_pct: null,
    steep_days: null,
    steep_days_max: null,
    vendor: null,
    purchase_date: null,
    purchase_cost,
    purchase_volume_ml,
    cost_per_ml,
    stock_ml,
    low_stock_threshold_ml: null,
    url,
    shop_url: null,
    notes,
    rating: 0,
    is_active: 1,
    is_stashed: item.isStashed === false ? 0 : 1,
    category: null,
    categories_csv: null,
    atf_stats_json: null,
    atf_stats_updated_at: null
  };
};

export function parseAtfFlavorStashJson(filePath: string): {
  rows: IngredientRow[];
  total: number;
  skipped: number;
} {
  const raw = readBoundedFile(filePath, importFileLimitBytes("stash", ".json")).toString("utf8");
  const parsed = JSON.parse(raw) as unknown;
  if (classifyJsonImportDocument(parsed) === "recipe") {
    throw createImportKindMismatchError("ingredients", "recipe");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("ATF JSON is not an array.");
  }
  assertImportRowLimit(parsed.length, "ATF JSON");

  const rows: IngredientRow[] = [];
  let skipped = 0;

  parsed.forEach((item, index) => {
    const row = atfItemToIngredientRow(item as AtfFlavorStashItem, index);
    if (!row) {
      skipped += 1;
      return;
    }
    rows.push(row);
  });

  return { rows, total: parsed.length, skipped };
}

export function parseAtfFlavorStashCsv(filePath: string): {
  rows: IngredientRow[];
  total: number;
  skipped: number;
} {
  const raw = readBoundedFile(filePath, importFileLimitBytes("stash", ".csv")).toString("utf8");
  if (classifyCsvImportDocument(raw) === "recipe") {
    throw createImportKindMismatchError("ingredients", "recipe");
  }
  const table = parseCsvTable(raw.replace(/^\uFEFF/, ""), ",", true);
  if (table.length === 0) {
    throw new Error("ATF CSV is empty.");
  }
  assertImportRowLimit(Math.max(0, table.length - 1), "ATF CSV");
  const header = (table[0] ?? []).map((value) => normalizeCsvHeaderKey(value));
  const col = (...names: string[]) => header.findIndex((value) => names.includes(value));
  const idx = {
    id: col("id"),
    name: col("name", "flavor", "flavour", "flavorname", "flavourname"),
    vendor: col("vendor", "manufacturer", "brand"),
    url: col("url"),
    density: col("density"),
    cost: col("cost"),
    volume: col("volume"),
    costPerML: col("costperml"),
    stockLevel: col("stocklevel"),
    location: col("location"),
    isStashed: col("isstashed")
  };
  if (idx.name < 0) {
    throw new Error("ATF CSV does not contain column 'name'.");
  }

  const rows: IngredientRow[] = [];
  let skipped = 0;
  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i] ?? [];
    const read = (index: number) => (index >= 0 && index < cells.length ? (cells[index] ?? "") : "");
    const candidate: AtfFlavorStashItem = {
      id: read(idx.id),
      name: read(idx.name),
      vendor: read(idx.vendor),
      url: read(idx.url),
      density: read(idx.density),
      cost: read(idx.cost),
      volume: read(idx.volume),
      costPerML: read(idx.costPerML),
      stockLevel: read(idx.stockLevel),
      location: read(idx.location),
      isStashed: parseBooleanish(read(idx.isStashed))
    };
    const row = atfItemToIngredientRow(candidate, i - 1, i + 1);
    if (!row) {
      skipped += 1;
      continue;
    }
    rows.push(row);
  }

  return { rows, total: Math.max(0, table.length - 1), skipped };
}

export function parseAtfFlavorStashFile(filePath: string): {
  rows: IngredientRow[];
  total: number;
  skipped: number;
} {
  return dispatchByFileExt(filePath, {
    csv: () => parseAtfFlavorStashCsv(filePath),
    fallback: () => parseAtfFlavorStashJson(filePath)
  });
}

export function parseElrFlavorStashJson(filePath: string): {
  rows: ImportFlavorCandidate[];
  total: number;
  skipped: number;
} {
  const raw = readBoundedFile(filePath, importFileLimitBytes("stash", ".json")).toString("utf8");
  const parsed = JSON.parse(raw) as unknown;
  if (classifyJsonImportDocument(parsed) === "recipe") {
    throw createImportKindMismatchError("ingredients", "recipe");
  }
  const sourceItems = parseElrRootArray(parsed);
  assertImportRowLimit(sourceItems.length, "ELR JSON");
  const rows: ImportFlavorCandidate[] = [];
  let skipped = 0;

  sourceItems.forEach((item, index) => {
    const rec = flattenElrEntry(asRecord(item) ?? {});
    const name = pickText(rec, ["name", "flavor", "flavour", "flavor_name", "flavour_name", "ingredient"]);
    if (!name) {
      skipped += 1;
      return;
    }
    const manufacturerRaw = pickText(rec, ["manufacturer", "vendor", "brand", "maker", "mfg", "company"]);
    const manufacturer = normalizeManufacturerLabel(manufacturerRaw) || "ELR";
    const sourceIdRaw = pickText(rec, ["id", "flavorId", "flavourId", "flavor_id", "flavour_id"]);
    const sourceId = sourceIdRaw || `${buildIdSlug(manufacturer)}-${buildIdSlug(name)}-${index + 1}`;
    const url = pickText(rec, ["url", "link", "flavor_url", "flavour_url"]) || null;
    const density = pickNumber(rec, ["density", "density_g_ml"], index + 1);
    const purchaseCost = pickNumber(rec, ["cost", "purchase_cost"], index + 1);
    const purchaseVolume = pickNumber(rec, ["volume", "purchase_volume_ml"], index + 1);
    const costPerMl = computeCostPerMl(
      purchaseCost,
      purchaseVolume,
      pickNumber(rec, ["costPerML", "cost_per_ml", "costPerMl"], index + 1)
    );
    const stockMl = pickNumber(rec, ["stockLevel", "stock_ml", "stock"], index + 1);
    const notes = pickText(rec, ["notes", "location"]) || null;
    rows.push(
      buildElrCandidate({
        sourceId,
        name,
        manufacturer,
        url,
        density,
        purchaseCost,
        purchaseVolume,
        costPerMl,
        stockMl,
        notes
      })
    );
  });

  return {
    rows,
    total: sourceItems.length,
    skipped
  };
}

const parseElrFlavorField = (rawValue: string, manufacturer: string) => {
  const raw = rawValue.trim();
  if (!raw) return { name: "", manufacturer: "" };
  const vendorMatch = raw.match(/\(([^()]{1,256})\)\s*$/u);
  if (!vendorMatch || typeof vendorMatch.index !== "number") {
    return { name: raw, manufacturer: "" };
  }
  const beforeVendor = raw.slice(0, vendorMatch.index).trim();
  const vendorRaw = (vendorMatch[1] ?? "").trim();
  if (manufacturer && normalizeManufacturerKey(manufacturer) !== normalizeManufacturerKey(vendorRaw)) {
    return { name: raw, manufacturer };
  }
  const vendor = normalizeManufacturerLabel(vendorRaw) || vendorRaw.toUpperCase();
  return {
    name: beforeVendor || raw,
    manufacturer: vendor
  };
};

export function parseElrFlavorStashCsv(filePath: string): {
  rows: ImportFlavorCandidate[];
  total: number;
  skipped: number;
} {
  const raw = readBoundedFile(filePath, importFileLimitBytes("stash", ".csv")).toString("utf8");
  if (classifyCsvImportDocument(raw) === "recipe") {
    throw createImportKindMismatchError("ingredients", "recipe");
  }
  const cleanedRaw = raw.replace(/^\uFEFF/, "");
  const headerRecord = splitCsvRecords(cleanedRaw)[0] ?? "";
  const delimiter = (parseCsvTable(headerRecord, ",")[0]?.length ?? 0) > 1 ? "," : ";";
  const table = parseCsvTable(cleanedRaw, delimiter, true);
  if (table.length === 0) {
    throw new Error("ELR CSV is empty.");
  }
  assertImportRowLimit(Math.max(0, table.length - 1), "ELR CSV");

  const header = (table[0] ?? []).map((value) => normalizeCsvHeaderKey(value));
  const findColumn = (candidates: string[]) => {
    for (const candidate of candidates) {
      const idx = header.findIndex((key) => key === candidate);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const idxFlavor = findColumn(["flavor", "flavour", "name", "ingredient"]);
  if (idxFlavor < 0) {
    throw new Error("ELR CSV does not contain column 'Flavor'.");
  }
  const idxVendor = findColumn(["manufacturer", "vendor", "brand", "maker"]);
  const idxId = findColumn(["id", "flavorid", "flavourid"]);
  const idxUrl = findColumn(["url", "link", "flavorurl", "flavoururl"]);
  const idxCost = findColumn(["cost", "purchasecost"]);
  const idxVolume = findColumn(["volume", "purchaservolume", "purchasevolume", "volumeml"]);
  const idxCostPerMl = findColumn(["costperml", "costpermilliliter"]);
  const idxStock = findColumn(["stock", "stocklevel", "stockml"]);
  const idxNote = findColumn(["note", "notes", "location", "comment"]);

  const rows: ImportFlavorCandidate[] = [];
  let skipped = 0;

  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i] ?? [];
    const flavorRaw = readCsvCell(cells, idxFlavor);
    const vendorFromColumn = idxVendor >= 0 ? normalizeManufacturerLabel(readCsvCell(cells, idxVendor)) : "";
    const parsedFlavor = parseElrFlavorField(flavorRaw, vendorFromColumn);
    const name = parsedFlavor.name.trim();
    if (!name) {
      skipped += 1;
      continue;
    }

    const manufacturer = parsedFlavor.manufacturer || vendorFromColumn || "ELR";
    const sourceIdRaw = readCsvCell(cells, idxId).trim();
    const sourceId = sourceIdRaw || `${buildIdSlug(manufacturer)}-${buildIdSlug(name)}-${i}`;
    const url = readCsvCell(cells, idxUrl).trim() || null;
    const purchaseCost = numOrNull(readCsvCell(cells, idxCost), "ELR", i + 1, "cost");
    const purchaseVolume = numOrNull(readCsvCell(cells, idxVolume), "ELR", i + 1, "volume");
    const costPerMl = computeCostPerMl(
      purchaseCost,
      purchaseVolume,
      numOrNull(readCsvCell(cells, idxCostPerMl), "ELR", i + 1, "costPerML")
    );
    const stockMl = numOrNull(readCsvCell(cells, idxStock), "ELR", i + 1, "stock");
    const notes = readCsvCell(cells, idxNote).trim() || null;

    rows.push(
      buildElrCandidate({
        sourceId,
        name,
        manufacturer,
        url,
        density: null,
        purchaseCost,
        purchaseVolume,
        costPerMl,
        stockMl,
        notes
      })
    );
  }

  return {
    rows,
    total: Math.max(0, table.length - 1),
    skipped
  };
}

export function parseElrFlavorStashFile(filePath: string): {
  rows: ImportFlavorCandidate[];
  total: number;
  skipped: number;
} {
  return dispatchByFileExt(filePath, {
    csv: () => parseElrFlavorStashCsv(filePath),
    fallback: () => parseElrFlavorStashJson(filePath)
  });
}

const VCC_FLAVOR_BASE_URL = "https://vceliquidrecipes.com/flavour/";

const normalizeVccFlavorUrl = (urlRaw: string, sourceId: string) => {
  const trimmed = urlRaw.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  const numericPart = trimmed || sourceId;
  return /^\d+$/.test(numericPart) ? `${VCC_FLAVOR_BASE_URL}${numericPart}` : null;
};

export function parseVccFlavorStashCsv(filePath: string): {
  rows: ImportFlavorCandidate[];
  total: number;
  skipped: number;
} {
  const raw = readBoundedFile(filePath, importFileLimitBytes("stash", ".csv")).toString("utf8");
  if (classifyCsvImportDocument(raw) === "recipe") {
    throw createImportKindMismatchError("ingredients", "recipe");
  }
  const records = splitCsvRecords(raw.replace(/^\uFEFF/, ""));
  const headerRecord = records.shift() ?? "";
  const commaHeader = parseCsvTable(headerRecord, ",")[0] ?? [];
  const delimiter = commaHeader.length > 1 ? "," : ";";
  const headerCells = parseCsvTable(headerRecord, delimiter, true)[0] ?? [];
  const firstRecord = records[0];
  const candidates =
    firstRecord === undefined
      ? [delimiter]
      : [",", ";"].filter(
          (separator) => (parseCsvTable(firstRecord, separator)[0]?.length ?? 0) === headerCells.length
        );
  if (firstRecord !== undefined && candidates.length !== 1)
    throw csvImportError(2, "ambiguous or invalid column structure.");
  const table = headerCells.length
    ? [headerCells, ...parseCsvTable(records.join("\n"), candidates[0] ?? delimiter, true, 1)]
    : [];
  for (const [index, cells] of table.entries()) {
    if (cells.length !== headerCells.length)
      throw csvImportError(index + 1, `expected ${headerCells.length} columns, found ${cells.length}.`);
  }
  if (table.length === 0) {
    throw new Error("VCC CSV is empty.");
  }
  assertImportRowLimit(Math.max(0, table.length - 1), "VCC CSV");

  const header = (table[0] ?? []).map((value) => normalizeCsvHeaderKey(value));
  const findColumn = (candidates: string[]) => {
    for (const candidate of candidates) {
      const idx = header.findIndex((key) => key === candidate);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const idxId = findColumn(["flavourid", "flavorid", "id"]);
  const idxName = findColumn(["flavourname", "flavorname", "name"]);
  const idxManufacturer = findColumn([
    "flavourcompany",
    "flavorcompany",
    "manufacturer",
    "vendor",
    "company",
    "brand"
  ]);
  const idxPrice = findColumn(["price", "cost", "purchasecost"]);
  const idxAmount = findColumn(["amount", "stock", "stockml", "volume"]);
  const idxNote = findColumn(["note", "notes", "comment"]);
  const idxUrl = findColumn(["url", "link", "flavoururl", "flavorurl"]);

  if (idxId < 0 || idxName < 0) {
    throw new Error("VCC CSV does not contain columns 'Flavour ID' and 'Flavour Name'.");
  }

  const rows: ImportFlavorCandidate[] = [];
  let skipped = 0;

  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i] ?? [];
    const sourceId = decodeHtmlEntities(readCsvCell(cells, idxId)).trim();
    const name = decodeHtmlEntities(readCsvCell(cells, idxName)).trim();
    if (!sourceId || !name) {
      skipped += 1;
      continue;
    }

    const manufacturerRaw = decodeHtmlEntities(readCsvCell(cells, idxManufacturer)).trim();
    const manufacturer = normalizeManufacturerLabel(manufacturerRaw) || manufacturerRaw || "VCC";
    const url = normalizeVccFlavorUrl(decodeHtmlEntities(readCsvCell(cells, idxUrl)), sourceId);
    const purchaseCost = numOrNull(readCsvCell(cells, idxPrice), "VCC", i + 1, "price");
    const amount = numOrNull(readCsvCell(cells, idxAmount), "VCC", i + 1, "amount");
    const notes = decodeHtmlEntities(readCsvCell(cells, idxNote)).trim() || null;

    rows.push(
      buildElrCandidate({
        source: "VCC",
        sourceId,
        name,
        manufacturer,
        url,
        density: null,
        purchaseCost,
        purchaseVolume: null,
        costPerMl: null,
        stockMl: amount,
        notes
      })
    );
  }

  return {
    rows,
    total: Math.max(0, table.length - 1),
    skipped
  };
}
