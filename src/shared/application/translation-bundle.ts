import {
  APP_BUNDLED_LANGUAGE_OPTIONS,
  isBundledLanguage,
  type BundledLanguage,
  type UiLanguageCode
} from "../language";
import type { TranslationScope } from "./translation-catalog";

type Dictionary = Record<string, string>;
export type TranslationBundle = Record<BundledLanguage, Dictionary>;
export const mergeTranslationBundles = (...sources: TranslationBundle[]): TranslationBundle =>
  Object.fromEntries(
    APP_BUNDLED_LANGUAGE_OPTIONS.map((language) => [
      language,
      Object.assign({}, ...sources.map((source) => source[language]))
    ])
  ) as TranslationBundle;

export const translationKey = (scope: TranslationScope, key: string) =>
  key.includes(".") ? key : `interface.${scope}.${key}`;

const rules = new Map<string, Intl.PluralRules>();
function translateCustom(
  english: Dictionary,
  scope: TranslationScope,
  language: UiLanguageCode,
  key: string,
  count: unknown,
  custom: Dictionary
) {
  const resolved = translationKey(scope, key);
  if (typeof count !== "number" || !Number.isFinite(count)) return custom[resolved] ?? english[key];
  const match = key.match(/^(.*?)(_ordinal)?_(zero|one|two|few|many|other)$/);
  if (!match) return custom[resolved] ?? english[key];
  const stem = `${match[1]}${match[2] ?? ""}`;
  if (!Object.hasOwn(english, stem + "_one") || !Object.hasOwn(english, stem + "_other"))
    return custom[resolved] ?? english[key];
  const type = match[2] ? "ordinal" : "cardinal";
  const plural = (locale: string) => {
    const cacheKey = locale + ":" + type;
    if (!rules.has(cacheKey)) rules.set(cacheKey, new Intl.PluralRules(locale, { type }));
    return stem + "_" + rules.get(cacheKey)!.select(count);
  };
  const customZero = translationKey(scope, stem + "_zero");
  if (!match[2] && count === 0 && Object.hasOwn(custom, customZero)) return custom[customZero];
  const fallback =
    !match[2] && count === 0 && Object.hasOwn(english, stem + "_zero") ? stem + "_zero" : plural("en");
  return custom[translationKey(scope, plural(language))] ?? english[fallback];
}

export function translateBundle(
  bundle: TranslationBundle,
  scope: TranslationScope,
  language: UiLanguageCode,
  key: string,
  values: Record<string, string | number> = {},
  custom: Dictionary = {}
) {
  const source = isBundledLanguage(language)
    ? bundle[language][key]
    : translateCustom(bundle.en, scope, language, key, values.count, custom);
  return (source ?? "").replace(/{{\s*([A-Za-z0-9_.-]+)\s*}}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : match
  );
}
