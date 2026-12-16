import localePolicy from "./locale-policy.json";

export const APP_DEFAULT_LANGUAGE = "de";
export const APP_FALLBACK_LANGUAGE = "en";

export type UiLanguageCode = keyof typeof localePolicy.languages;
export const languageFlagRegion = (language: UiLanguageCode) =>
  language === "en" ? "GB" : new Intl.Locale(language).maximize().region;
export const languageName = (language: UiLanguageCode): string => {
  const name = new Intl.DisplayNames([language], { type: "language" }).of(language) ?? language;
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
};
export const APP_LANGUAGE_OPTIONS = Object.keys(localePolicy.languages) as readonly UiLanguageCode[];
export const APP_UI_LANGUAGE_OPTIONS = APP_LANGUAGE_OPTIONS;
export type BundledLanguage = "de" | "en" | "fr" | "es";
export const APP_BUNDLED_LANGUAGE_OPTIONS = APP_LANGUAGE_OPTIONS.filter(
  (code): code is BundledLanguage => localePolicy.languages[code]
);
export const isBundledLanguage = (language: string): language is BundledLanguage =>
  APP_BUNDLED_LANGUAGE_OPTIONS.some((code) => code === language);

export const normalizeBundledLanguage = (value: string | null | undefined): BundledLanguage => {
  const base = String(value ?? "")
    .trim()
    .replace(/_/g, "-")
    .split("-")[0]!
    .toLowerCase();
  return isBundledLanguage(base) ? base : APP_FALLBACK_LANGUAGE;
};

// Keep the native calendar in the UI language with day-first dates and a 24-hour clock.
export const europeanDateLocale = (language: string): string => {
  const base = normalizeBundledLanguage(language);
  return base === "en" ? "en-GB" : base;
};

export type AppLanguageCode = (typeof APP_LANGUAGE_OPTIONS)[number] | (string & {});

const LANGUAGE_CODE_MAP = new Map<string, string>(
  APP_LANGUAGE_OPTIONS.map((code) => [code.toLowerCase(), code])
);
const UI_LANGUAGE_CODE_MAP = new Map<string, UiLanguageCode>(
  APP_UI_LANGUAGE_OPTIONS.map((code) => [code.toLowerCase(), code] as const)
);

const normalizeTagShape = (valueRaw: string) => {
  const raw = String(valueRaw ?? "")
    .trim()
    .replace(/_/g, "-");
  if (!raw) return "";
  const parts = raw.split("-").filter(Boolean);
  const [firstPart, ...tailParts] = parts;
  if (!firstPart) return "";
  const language = firstPart.toLowerCase();
  if (tailParts.length === 0) return language;
  const rest = tailParts.map((part) => {
    if (part.length === 2) return part.toUpperCase();
    if (part.length === 4) return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    return part.toLowerCase();
  });
  return [language, ...rest].join("-");
};

export const normalizeLanguageCode = (
  valueRaw: string | null | undefined,
  fallback: string = APP_FALLBACK_LANGUAGE
) => {
  const normalized = normalizeTagShape(String(valueRaw ?? ""));
  if (!normalized) return fallback;

  const exact = LANGUAGE_CODE_MAP.get(normalized.toLowerCase());
  if (exact) return exact;

  const base = normalized.split("-")[0]?.toLowerCase() ?? "";
  if (!base) return fallback;

  const baseKnown = LANGUAGE_CODE_MAP.get(base);
  if (baseKnown) return baseKnown;

  if (base === "de") return APP_DEFAULT_LANGUAGE;
  if (base === "en") return APP_FALLBACK_LANGUAGE;
  return fallback;
};

export const normalizeUiLanguageCode = (
  valueRaw: string | null | undefined,
  fallback: UiLanguageCode = APP_DEFAULT_LANGUAGE
): UiLanguageCode => {
  const normalized = normalizeLanguageCode(valueRaw, fallback);
  const exactUiCode = UI_LANGUAGE_CODE_MAP.get(normalized.toLowerCase());
  if (exactUiCode) return exactUiCode;

  const base = normalized.split("-")[0]?.toLowerCase() ?? "";
  if (!base) return fallback;

  for (const code of APP_UI_LANGUAGE_OPTIONS) {
    const lower = code.toLowerCase();
    if (lower === base || lower.startsWith(`${base}-`)) return code;
  }

  return fallback;
};
