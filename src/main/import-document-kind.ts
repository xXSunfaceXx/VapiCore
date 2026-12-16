import { normalizeCsvHeaderKey, parseCsvTable } from "../shared/utils/csv";

export type ImportDocumentKind = "ingredients" | "recipe" | "unknown";

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const hasArray = (record: Record<string, unknown>, keys: readonly string[]) =>
  keys.some((key) => Array.isArray(record[key]));

const looksLikeRecipeRecord = (record: Record<string, unknown>) => {
  if (Array.isArray(record.recipeFlavors) || Array.isArray(record.recipe_flavors)) return true;
  if (asRecord(record.recipe) && Array.isArray(record.lines)) return true;
  const exchange = asRecord(record.exchange);
  if (exchange && asRecord(exchange.recipe) && Array.isArray(exchange.lines)) return true;
  return false;
};

const looksLikeIngredientRecord = (record: Record<string, unknown>) => {
  const hasName = [record.name, record.flavor, record.flavour, record.flavorName, record.flavourName].some(
    (value) => typeof value === "string" && value.trim().length > 0
  );
  if (!hasName) return false;
  return [
    "vendor",
    "manufacturer",
    "brand",
    "density",
    "cost",
    "volume",
    "stock",
    "stockLevel",
    "isStashed",
    "flavorId",
    "flavourId"
  ].some((key) => key in record);
};

export const classifyJsonImportDocument = (value: unknown): ImportDocumentKind => {
  const rootRows = Array.isArray(value) ? value : null;
  if (rootRows) {
    const records = rootRows.map(asRecord).filter((record): record is Record<string, unknown> => Boolean(record));
    if (records.some(looksLikeRecipeRecord)) return "recipe";
    if (records.some(looksLikeIngredientRecord)) return "ingredients";
    return "unknown";
  }

  const root = asRecord(value);
  if (!root) return "unknown";
  if (looksLikeRecipeRecord(root)) return "recipe";

  const ingredientCollectionKeys = ["flavors", "flavours", "ingredients", "items", "stash"] as const;
  if (hasArray(root, ingredientCollectionKeys)) {
    const records = ingredientCollectionKeys
      .flatMap((key) => (Array.isArray(root[key]) ? root[key] : []))
      .map(asRecord)
      .filter((record): record is Record<string, unknown> => Boolean(record));
    if (records.some(looksLikeRecipeRecord)) return "recipe";
    if (records.some(looksLikeIngredientRecord) || records.length > 0) return "ingredients";
  }
  return looksLikeIngredientRecord(root) ? "ingredients" : "unknown";
};

const parseCsvHeader = (raw: string) => {
  const firstLine = raw.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const comma = parseCsvTable(firstLine, ",")[0] ?? [];
  const semicolon = parseCsvTable(firstLine, ";")[0] ?? [];
  const cells = semicolon.length > comma.length ? semicolon : comma;
  return new Set(cells.map((value) => normalizeCsvHeaderKey(value)).filter(Boolean));
};

const hasAny = (header: ReadonlySet<string>, keys: readonly string[]) => keys.some((key) => header.has(key));

export const classifyCsvImportDocument = (raw: string): ImportDocumentKind => {
  const header = parseCsvHeader(raw);
  if (header.size === 0) return "unknown";

  if (hasAny(header, ["recipeflavors", "recipeflavours"])) return "recipe";
  if (header.has("recipename") && hasAny(header, ["flavors", "flavours"])) return "recipe";

  if (hasAny(header, ["flavorid", "flavourid"]) && hasAny(header, ["flavorname", "flavourname"])) {
    return "ingredients";
  }
  if (
    hasAny(header, ["name", "flavor", "flavour", "flavorname", "flavourname", "ingredient"]) &&
    hasAny(header, [
      "vendor",
      "manufacturer",
      "brand",
      "density",
      "cost",
      "volume",
      "costperml",
      "stock",
      "stocklevel",
      "isstashed",
      "singlepercentage",
      "singlepercent",
      "singlepct"
    ])
  ) {
    return "ingredients";
  }
  return "unknown";
};
