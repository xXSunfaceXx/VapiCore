import { z } from "zod";
import { isBundledLanguage, APP_UI_LANGUAGE_OPTIONS, type UiLanguageCode } from "./language";
export const TRANSLATION_MAX_BYTES = 1024 * 1024;
export const TRANSLATION_MAX_PACKS = 10;
const hasUnsafeText = (text: string) => {
  if (/[\u202a-\u202e\u2066-\u2069]|<\/?[A-Za-z!]|\$\(/.test(text)) return true;
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return true;
  }
  return false;
};
const safeText = z
  .string()
  .max(12000)
  .refine((text) => !hasUnsafeText(text));
const keyPattern = /^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)*$/;
const safeKey = (key: string) =>
  key.length <= 240 &&
  keyPattern.test(key) &&
  !key.split(".").some((part) => ["constructor", "prototype"].includes(part));

export const translationLanguageSchema = z
  .enum(APP_UI_LANGUAGE_OPTIONS)
  .refine((code) => !isBundledLanguage(code), "Bundled languages cannot be replaced.");
export const translationPackSchema = z
  .object({
    format: z.literal("vapicore-translation"),
    version: z.literal(1),
    language: translationLanguageSchema,
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((text) => !hasUnsafeText(text) && !/[\r\n\t]/.test(text)),
    sourceVersion: z.string().regex(/^[a-f0-9]{64}$/),
    texts: z
      .unknown()
      .refine((texts) =>
        Boolean(
          texts &&
          typeof texts === "object" &&
          !Array.isArray(texts) &&
          Object.keys(texts).length <= 6000 &&
          Object.keys(texts).every(safeKey)
        )
      )
      .pipe(z.record(z.string().refine(safeKey), safeText))
  })
  .strict();

// Spanish was importable before becoming bundled. Preserve old files in backups,
// but never activate them or accept them through the import/edit APIs.
export const archivedTranslationPackSchema = translationPackSchema.extend({
  language: z.union([translationLanguageSchema, z.literal("es")])
});
export const TRANSLATION_MAX_ARCHIVED_PACKS = TRANSLATION_MAX_PACKS + 1;

export type TranslationPack = z.infer<typeof translationPackSchema>;
export const translationEntrySchema = z
  .object({
    pack: translationPackSchema,
    missing: z.number().int().nonnegative(),
    ignored: z.number().int().nonnegative(),
    outdated: z.boolean(),
    revision: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict();
export type TranslationEntry = z.infer<typeof translationEntrySchema>;
export const translationSnapshotSchema = z
  .object({
    entries: z.array(translationEntrySchema).max(TRANSLATION_MAX_PACKS),
    invalidFiles: z.number().int().nonnegative()
  })
  .strict();
export type TranslationSnapshot = z.infer<typeof translationSnapshotSchema>;

export const flattenTranslationSource = (
  source: Record<string, unknown>,
  prefix = ""
): Record<string, string> => {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(source)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (!safeKey(fullKey)) throw new Error("Invalid translation source key.");
    if (typeof value === "string") entries.push([fullKey, value]);
    else if (value && typeof value === "object" && !Array.isArray(value)) {
      entries.push(...Object.entries(flattenTranslationSource(value as Record<string, unknown>, fullKey)));
    } else throw new Error("Invalid translation source value.");
  }
  return Object.fromEntries(entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
};

const parameters = (text: string, plural: boolean) => {
  const names = new Set<string>();
  const rest = text.replace(/{{\s*([A-Za-z0-9_.-]+)\s*}}/g, (_match, name: string) => {
    if (!plural || name !== "count") names.add(name);
    return "";
  });
  if (rest.includes("{{") || rest.includes("}}")) throw new Error("Invalid translation placeholder.");
  return [...names].sort().join("|");
};

export const translationContracts = (source: Record<string, string>, language: UiLanguageCode) => {
  const contracts = new Map<string, { source: string; family: string | null; required: boolean }>();
  const families = new Map<string, { source: string; ordinal: boolean }>();
  const pluralPattern = /^(.*?)(_ordinal)?_(zero|one|two|few|many|other)$/;
  for (const [key, text] of Object.entries(source)) {
    const match = key.match(pluralPattern);
    const stem = match ? `${match[1]}${match[2] ?? ""}` : "";
    if (match && Object.hasOwn(source, `${stem}_one`) && Object.hasOwn(source, `${stem}_other`)) {
      families.set(stem, { source: source[`${stem}_other`]!, ordinal: Boolean(match[2]) });
    } else contracts.set(key, { source: text, family: null, required: true });
  }
  for (const [family, entry] of families) {
    const forms = new Intl.PluralRules(language, {
      type: entry.ordinal ? "ordinal" : "cardinal"
    }).resolvedOptions().pluralCategories;
    for (const form of forms)
      contracts.set(`${family}_${form}`, { source: entry.source, family, required: true });
    if (!entry.ordinal && !forms.includes("zero"))
      contracts.set(`${family}_zero`, { source: entry.source, family, required: false });
  }
  return contracts;
};

export const validateTranslationPack = (
  raw: unknown,
  source: Record<string, string>,
  sourceVersion: string,
  stored = false
): Omit<TranslationEntry, "revision"> => {
  const pack = translationPackSchema.parse(raw);
  const contracts = translationContracts(source, pack.language);
  const texts: Record<string, string> = {};
  let ignored = 0;
  for (const [key, text] of Object.entries(pack.texts)) {
    const contract = contracts.get(key);
    if (!contract) {
      ignored += 1;
      continue;
    }
    if (!text.trim() && contract.source !== "") continue;
    try {
      if (
        parameters(text, Boolean(contract.family)) !== parameters(contract.source, Boolean(contract.family))
      ) {
        throw new Error("Translation placeholders do not match.");
      }
      texts[key] = text;
    } catch (error) {
      if (!stored) throw error;
      ignored += 1;
    }
  }
  const incompleteFamilies = new Set<string>();
  for (const [key, contract] of contracts) {
    if (contract.family && contract.required && !Object.hasOwn(texts, key))
      incompleteFamilies.add(contract.family);
  }
  for (const [key, contract] of contracts) {
    if (contract.family && incompleteFamilies.has(contract.family)) delete texts[key];
  }
  const missing = [...contracts].filter(
    ([key, contract]) => contract.required && !Object.hasOwn(texts, key)
  ).length;
  return { pack: { ...pack, texts }, missing, ignored, outdated: pack.sourceVersion !== sourceVersion };
};
