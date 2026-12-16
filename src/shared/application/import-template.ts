import type { BundledLanguage } from "../language";
import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../language";
import { parseCsvTable, splitCsvRecords, normalizeCsvHeaderKey } from "../utils/csv";
import texts from "./import-template-texts.json";
import { z } from "zod";

/** Versioned CSV field meanings, independent of the selected UI or custom translations. */
export type ImportTemplateKind = "ingredients" | "recipes";
const fieldDefinitions = {
  manufacturer: { header: "headerManufacturer", example: "CAP" },
  name: { header: "headerName", example: "Vanilla Custard" },
  stockMl: { header: "headerStockMl", example: "10 ml" },
  note: { header: "headerNote", example: "" },
  singlePct: { header: "headerSinglePct", example: "5" },
  maxPct: { header: "headerMaxPct", example: "8" },
  rating: { header: "headerRating", example: "4.5" },
  steepDays: { header: "headerSteepDays", example: "7" },
  steepDaysMax: { header: "headerSteepDaysMax", example: "14" },
  purchaseCost: { header: "headerPurchaseCost", example: "3.50" },
  purchaseVolumeMl: { header: "headerPurchaseVolumeMl", example: "10 ml" },
  atfUrl: { header: "headerAtfUrl", example: "" },
  kind: { header: "headerKind", example: "Aroma" },
  pgPct: { header: "headerPgPct", example: "100" },
  vgPct: { header: "headerVgPct", example: "0" },
  nicotineMgMl: { header: "headerNicotineMgMl", example: "" },
  density: { header: "headerDensity", example: "1.04" },
  recommendedPct: { header: "headerRecommendedPct", example: "3" },
  lowStockMl: { header: "headerLowStockMl", example: "5 ml" },
  vendor: { header: "headerVendor", example: "" },
  purchaseDate: { header: "headerPurchaseDate", example: "23.11.2026" },
  costPerMl: { header: "headerCostPerMl", example: "0.35" },
  shopUrl: { header: "headerShopUrl", example: "" },
  categoryNames: { header: "headerCategoryNames", example: "" },
  tags: { header: "headerTags", example: "Vanilla, Cream" },
  containerName: { header: "headerContainerName", example: "A" },
  position: { header: "headerPosition", example: "01" },
  recipeKey: { header: "headerRecipeKey", example: "R001" },
  recipeName: { header: "headerRecipeName", example: "Vanilla Mix" },
  percent: { header: "headerPercent", example: "2.5 %" }
} as const;
export type ImportTemplateFieldKey = keyof typeof fieldDefinitions;
const fields: Record<ImportTemplateKind, readonly ImportTemplateFieldKey[]> = {
  ingredients: [
    "manufacturer",
    "name",
    "kind",
    "stockMl",
    "containerName",
    "position",
    "lowStockMl",
    "note",
    "singlePct",
    "maxPct",
    "recommendedPct",
    "rating",
    "steepDays",
    "costPerMl",
    "purchaseDate",
    "vendor",
    "shopUrl",
    "tags",
    "pgPct",
    "vgPct",
    "nicotineMgMl"
  ],
  recipes: ["recipeName", "manufacturer", "name", "percent", "steepDays", "note", "recipeKey"]
};
// Previously offered optional columns remain readable in already completed templates.
const legacyIngredientFields: readonly ImportTemplateFieldKey[] = [
  "steepDaysMax",
  "purchaseCost",
  "purchaseVolumeMl",
  "categoryNames",
  "density",
  "atfUrl"
];
const required: Record<ImportTemplateKind, readonly ImportTemplateFieldKey[]> = {
  ingredients: ["manufacturer", "name"],
  recipes: ["recipeName", "manufacturer", "name", "percent"]
};
export type ImportTemplateField = {
  key: ImportTemplateFieldKey;
  header: string;
  required: boolean;
  example: string;
};

/** Names supplied by a file remain untrusted labels until Main resolves them in the current profile. */
export const importTemplateIngredientMetadataSchema = z
  .object({
    rowIndex: z.number().int().min(0).max(49_999),
    categoryNames: z.array(z.string().trim().min(1).max(64)).max(512).optional(),
    densityProvided: z.boolean().optional(),
    containerName: z.string().trim().min(1).max(24).nullable().optional(),
    position: z.string().trim().min(1).max(6).nullable().optional()
  })
  .strict();
export type ImportTemplateIngredientMetadata = z.infer<typeof importTemplateIngredientMetadataSchema>;
export const importTemplateHeaderKey = (key: ImportTemplateFieldKey) => fieldDefinitions[key].header;

export function importTemplateFields(
  kind: ImportTemplateKind,
  language: BundledLanguage
): ImportTemplateField[] {
  return fields[kind].map((key) => ({
    key,
    header: texts[language][importTemplateHeaderKey(key)],
    required: required[kind].includes(key),
    example: key === "kind" ? texts[language].exampleKind : fieldDefinitions[key].example
  }));
}
const csvCell = (value: string) => (/[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
export function buildImportTemplateCsv(kind: ImportTemplateKind, language: BundledLanguage): string {
  return (
    "\uFEFF" +
    importTemplateFields(kind, language)
      .map((field) => csvCell(field.header))
      .join(";") +
    "\r\n"
  );
}
const headerKey = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const knownHeaders = new Map<string, ImportTemplateFieldKey>();
const registerHeader = (value: string, key: ImportTemplateFieldKey) => {
  const header = headerKey(value);
  const existing = knownHeaders.get(header);
  if (existing && existing !== key) throw new Error("Conflicting import template headers");
  knownHeaders.set(header, key);
};
for (const language of APP_BUNDLED_LANGUAGE_OPTIONS) {
  for (const key of Object.keys(fieldDefinitions) as ImportTemplateFieldKey[]) {
    registerHeader(texts[language][importTemplateHeaderKey(key)], key);
  }
}
// Preserve the exact headings of previously downloaded templates.
const legacyHeaders: Partial<Record<ImportTemplateFieldKey, readonly string[]>> = {
  costPerMl: ["Preis pro ml", "Price per ml", "Prix par ml", "Precio por ml"],
  stockMl: ["Bestand", "Stock", "Existencias", "Bestand (ml)", "Stock (ml)", "Existencias (ml)"],
  singlePct: [
    "Eigene Single",
    "Own single",
    "Dosage personnel seul",
    "Dosis individual propia",
    "Eigene Single (%)",
    "Own single (%)",
    "Dosage personnel seul (%)",
    "Dosis individual propia (%)"
  ],
  maxPct: [
    "Eigene Max",
    "Own max",
    "Dosage maximal personnel",
    "Dosis máxima propia",
    "Eigene Max (%)",
    "Own max (%)",
    "Dosage maximal personnel (%)",
    "Dosis máxima propia (%)"
  ],
  recommendedPct: [
    "Eigene Empfehlung",
    "Own recommendation",
    "Dosage personnel conseillé",
    "Dosis propia recomendada"
  ],
  lowStockMl: ["Bestandsalarm", "Stock alert", "Alerte de stock", "Alerta de existencias"],
  steepDaysMax: ["Maturation maximale (jours)", "Maceración máxima (días)"],
  purchaseVolumeMl: [
    "Kaufvolumen (ml)",
    "Purchase volume (ml)",
    "Volume acheté (ml)",
    "Volumen comprado (ml)"
  ],
  percent: ["Anteil (%)", "Share (%)", "Proportion (%)", "Proporción (%)"]
};
for (const key of Object.keys(legacyHeaders) as ImportTemplateFieldKey[]) {
  for (const header of legacyHeaders[key]!) registerHeader(header, key);
}
export type ImportTemplateHeader = {
  kind: ImportTemplateKind;
  columns: (ImportTemplateFieldKey | null)[];
  headers: string[];
  ignoredColumns: string[];
  delimiter: ";" | ",";
};
export function inspectImportTemplate(text: string): ImportTemplateHeader | null {
  const firstRecord = splitCsvRecords(text.replace(/^\uFEFF/, ""))[0];
  if (!firstRecord) return null;
  const comma = parseCsvTable(firstRecord, ",")[0] ?? [];
  const semicolon = parseCsvTable(firstRecord, ";")[0] ?? [];
  const delimiter = semicolon.length > comma.length ? ";" : ",";
  const headers = delimiter === ";" ? semicolon : comma;
  const legacyKeys = new Set(headers.map(normalizeCsvHeaderKey));
  if (
    ["isstashed", "stocklevel", "flavourcompany", "flavorcompany", "recipeflavors", "flavours"].some((key) =>
      legacyKeys.has(key)
    )
  )
    return null;
  const resolved = headers.map((header) => knownHeaders.get(headerKey(header)) ?? null);
  // A dedicated flavor-name heading distinguishes the template from ATF/ELR/VCC exports.
  if (!resolved.includes("name")) return null;
  const kind = resolved.some((key) => key === "recipeName" || key === "recipeKey" || key === "percent")
    ? "recipes"
    : "ingredients";
  const columns = resolved.map((key) =>
    key && (fields[kind].includes(key) || (kind === "ingredients" && legacyIngredientFields.includes(key)))
      ? key
      : null
  );
  return {
    kind,
    columns,
    headers,
    delimiter,
    ignoredColumns: headers
      .filter((header, index) => !columns[index] && header.trim())
      .map((header) => header.trim())
  };
}
