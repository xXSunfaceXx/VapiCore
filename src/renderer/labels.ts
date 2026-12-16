import texts from "../shared/application/labels-texts.json";
import {
  APP_UI_LANGUAGE_OPTIONS,
  type UiLanguageCode,
  APP_BUNDLED_LANGUAGE_OPTIONS
} from "../shared/language";
import { translate } from "./translations/runtime";
export const languages = APP_BUNDLED_LANGUAGE_OPTIONS;
export type { BundledLanguage } from "../shared/language";
export type Language = UiLanguageCode;
export type LabelKey = keyof typeof texts.de;
type Labels = Record<LabelKey, string>;
export const messages = Object.fromEntries(
  APP_UI_LANGUAGE_OPTIONS.map((language) => [
    language,
    Object.defineProperties(
      {},
      Object.fromEntries(
        Object.keys(texts.en).map((key) => [
          key,
          {
            enumerable: true,
            get: () => translate(texts, "labels", language, key)
          }
        ])
      )
    )
  ])
) as Record<Language, Labels>;
