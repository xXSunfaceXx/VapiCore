import type { UiLanguageCode } from "../language";
import {
  mergeTranslationBundles,
  translateBundle,
  translationKey,
  type TranslationBundle
} from "./translation-bundle";
import diagnostics from "./diagnostics-texts.json";
import databaseImport from "./database-import-texts.json";
import databaseFile from "./database-file-texts.json";
import location from "./location-texts.json";
import backups from "./backup-texts.json";
import labels from "./labels-texts.json";
import translations from "./translation-texts.json";
import aromaMap from "../../renderer/application/aroma-map/texts.json";
import statistics from "../../renderer/application/statistics/texts.json";
import features from "../../renderer/application/features/texts.json";
import administration from "../../renderer/application/administration/texts.json";
import iconPicker from "../../renderer/application/administration/icon-picker-texts.json";
import colors from "../../renderer/application/colors/texts.json";
import printing from "../../renderer/application/labels/texts.json";
import usage from "../../renderer/application/atf-usage/texts.json";
import network from "../../renderer/application/network/texts.json";
import base from "./base-mix-texts.json";
import exchange from "./exchange-texts.json";
import input from "./recipe-input-texts.json";
import qr from "./recipe-qr-texts.json";
import updates from "../../renderer/application/updates/texts.json";
import importTemplates from "./import-template-texts.json";
import { workflowBundle as workflow } from "./workflow-bundle";
import { manualCatalog } from "../../renderer/application/manual/catalog";

import settings from "./settings-texts.json";
import runtime from "./runtime-texts.json";
import scale from "./scale-texts.json";

export type { BundledLanguage } from "../language";
export const translationCatalog = {
  manual: manualCatalog,
  updates,
  scale,
  runtime,
  settings,
  diagnostics,
  "database-import": databaseImport,
  "database-file": databaseFile,
  location,
  backups,
  labels,
  workflow,
  translations,
  statistics,
  "aroma-map": aromaMap,
  features,
  administration: mergeTranslationBundles(administration, iconPicker),
  colors,
  printing,
  "atf-usage": usage,
  network,
  "base-mix": base,
  exchange,
  "recipe-input": input,
  "recipe-qr": qr,
  "import-template": importTemplates
} satisfies Record<string, TranslationBundle>;
export type TranslationScope = keyof typeof translationCatalog;
export { translationKey };
export const translationSource: Record<string, string> = {};
for (const [scope, bundle] of Object.entries(translationCatalog)) {
  for (const [key, value] of Object.entries(bundle.en)) {
    const resolved = translationKey(scope as TranslationScope, key);
    if (translationSource[resolved] !== undefined && translationSource[resolved] !== value)
      throw new Error("Conflicting translation source: " + resolved);
    translationSource[resolved] = value;
  }
}
export { isBundledLanguage } from "../language";

export function translateCatalog(
  scope: TranslationScope,
  language: UiLanguageCode,
  key: string,
  values: Record<string, string | number> = {},
  custom: Record<string, string> = {}
) {
  return translateBundle(translationCatalog[scope], scope, language, key, values, custom);
}
