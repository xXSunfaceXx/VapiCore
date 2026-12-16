import { createSignal } from "solid-js";
import type { TranslationEntry } from "../../shared/user-translations";
import type { UiLanguageCode } from "../../shared/language";
import type { TranslationScope } from "../../shared/application/translation-catalog";

import { translateBundle, type TranslationBundle } from "../../shared/application/translation-bundle";

const [entries, setEntries] = createSignal<readonly TranslationEntry[]>([]);
export const configureTranslations = (next: readonly TranslationEntry[]) => setEntries(next);
export const translate = (
  bundle: TranslationBundle,
  scope: TranslationScope,
  language: UiLanguageCode,
  key: string,
  values: Record<string, string | number> = {}
) =>
  translateBundle(
    bundle,
    scope,
    language,
    key,
    values,
    entries().find((entry) => entry.pack.language === language)?.pack.texts
  );
