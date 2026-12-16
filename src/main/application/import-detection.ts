import { inspectImportTemplate } from "../../shared/application/import-template";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { parseCsvTable, normalizeCsvHeaderKey } from "../../shared/utils/csv";
import { importFileLimitBytes } from "../import-limits";
import { type ExchangeKind, exchangeKindSchema } from "../../shared/application/exchange-contract";

export const detectedKindsSchema = exchangeKindSchema
  .array()
  .min(1)
  .max(4)
  .refine((kinds) => new Set(kinds).size === kinds.length);
export const detectionPathSchema = z.string().min(1).max(32768).refine(path.isAbsolute);
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const recipeRecord = (row: Record<string, unknown>) =>
  Array.isArray(row.recipeFlavors) ||
  Boolean(record(row.recipe) && Array.isArray(row.lines)) ||
  Boolean(record(row.exchange)?.recipe && Array.isArray(record(row.exchange)?.lines));
const named = (row: Record<string, unknown>, keys: string[]) =>
  keys.some((key) => typeof row[key] === "string" && String(row[key]).trim());

function jsonRowKinds(row: Record<string, unknown>): ExchangeKind[] {
  if (recipeRecord(row)) return "isStashed" in row || "stockLevel" in row ? [] : ["recipe-file"];
  if (
    ["flavor", "flavour", "ingredient", "item", "data"].some((key) => {
      const nested = record(row[key]);
      return nested && named(nested, ["name", "flavor", "flavour", "ingredient"]);
    })
  )
    return ["stash-elr"];
  if (!named(row, ["name", "flavor", "flavour", "flavor_name", "ingredient"])) return [];
  const atf = "isStashed" in row || ("stockLevel" in row && "vendor" in row);
  const elr =
    named(row, ["manufacturer", "brand", "maker", "mfg", "company"]) ||
    !named(row, ["name"]) ||
    ["stock_ml", "stock", "purchase_cost", "purchase_volume_ml", "cost_per_ml", "flavor_id", "flavorId"].some(
      (key) => key in row
    );
  if (atf && elr) return [];
  if (atf) return ["stash-atf"];
  if (elr) return ["stash-elr"];
  if (["vendor", "density", "cost", "volume", "id", "url"].some((key) => key in row))
    return ["stash-atf", "stash-elr"];
  return [];
}

function detectJson(value: unknown): ExchangeKind[] {
  const root = record(value);
  if (root && recipeRecord(root)) return jsonRowKinds(root);
  if (root) {
    const collections = ["flavors", "flavour", "ingredients", "items", "data", "stash"].filter((key) =>
      Array.isArray(root[key])
    );
    if (collections.length > 1) return [];
    const rows = collections.length === 1 ? (root[collections[0]!] as unknown[]) : Object.values(root);
    if (!rows.length || rows.some((row) => !record(row) || !jsonRowKinds(record(row)!).includes("stash-elr")))
      return [];
    return ["stash-elr"];
  }
  if (!Array.isArray(value) || !value.length) return [];
  let candidates: ExchangeKind[] = ["recipe-file", "stash-atf", "stash-elr"];
  let recognized = false;
  for (const valueRow of value) {
    const row = record(valueRow);
    if (!row || !Object.keys(row).length) continue;
    const kinds = jsonRowKinds(row);
    if (!kinds.length) return [];
    recognized = true;
    candidates = candidates.filter((kind) => kinds.includes(kind));
    if (!candidates.length) return [];
  }
  return recognized ? candidates : [];
}

function detectCsv(text: string): ExchangeKind[] {
  const template = inspectImportTemplate(text);
  if (template) return [template.kind === "ingredients" ? "stash-template" : "recipe-template"];
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const comma = parseCsvTable(firstLine, ",")[0] ?? [];
  const semicolon = parseCsvTable(firstLine, ";")[0] ?? [];
  const delimiter = semicolon.length > comma.length ? ";" : ",";
  const header = new Set((delimiter === ";" ? semicolon : comma).map(normalizeCsvHeaderKey));
  const has = (...keys: string[]) => keys.some((key) => header.has(key));
  const recipe = header.has("recipeflavors") || (header.has("recipename") && header.has("flavours"));
  if (recipe) return has("isstashed", "stocklevel", "flavourcompany", "flavorcompany") ? [] : ["recipe-file"];
  const atf = delimiter === "," && has("name", "flavor", "flavour", "flavorname", "flavourname");
  const elr = has("flavor", "flavour", "name", "ingredient");
  const vcc = has("flavourid", "flavorid", "id") && has("flavourname", "flavorname", "name");
  if (
    !has(
      "id",
      "flavourid",
      "flavorid",
      "manufacturer",
      "vendor",
      "brand",
      "company",
      "flavourcompany",
      "flavorcompany",
      "stock",
      "stocklevel",
      "amount",
      "density",
      "cost",
      "price",
      "volume",
      "isstashed",
      "notes"
    )
  )
    return [];
  const atfSignature =
    has("isstashed") || (header.has("stocklevel") && header.has("vendor") && header.has("name"));
  const vccSignature = has("flavourcompany", "flavorcompany");
  if (atfSignature && vccSignature) return [];
  if (atfSignature) return atf ? ["stash-atf"] : [];
  if (vccSignature) return vcc ? ["stash-vcc"] : [];
  if (elr && !vcc && has("stock", "stockml", "purchasecost", "purchasevolumeml")) return ["stash-elr"];
  const candidates: ExchangeKind[] = [];
  if (atf) candidates.push("stash-atf");
  if (elr) candidates.push("stash-elr");
  if (vcc) candidates.push("stash-vcc");
  return candidates;
}

export function detectImportContent(text: string, extension: string): ExchangeKind[] {
  const content = text.replace(/^\uFEFF/, "");
  if (extension.toLowerCase() === ".json") {
    try {
      return detectJson(JSON.parse(content));
    } catch {
      return [];
    }
  }
  return extension.toLowerCase() === ".csv" ? detectCsv(content) : [];
}

export function detectImportFile(input: unknown) {
  const filename = detectionPathSchema.parse(input);
  const extension = path.extname(filename).toLowerCase();
  const limit = importFileLimitBytes("recipe", extension);
  if (!limit || fs.lstatSync(filename).isSymbolicLink()) throw new Error("Invalid import file");
  const descriptor = fs.openSync(filename, "r");
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit) throw new Error("Invalid import file");
    const buffer = Buffer.alloc(stat.size + 1);
    let read = 0;
    while (read < buffer.length) {
      const count = fs.readSync(descriptor, buffer, read, buffer.length - read, null);
      if (!count) break;
      read += count;
    }
    if (read !== stat.size) throw new Error("Import file changed");
    return detectedKindsSchema.parse(
      detectImportContent(buffer.subarray(0, read).toString("utf8"), extension)
    );
  } finally {
    fs.closeSync(descriptor);
  }
}
