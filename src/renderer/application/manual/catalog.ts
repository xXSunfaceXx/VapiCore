import { mergeTranslationBundles } from "../../../shared/application/translation-bundle";
import interfaceTexts from "./texts.json";
import mixingTexts from "./mixing-texts.json";
import libraryTexts from "./library-texts.json";
import settingsTexts from "./settings-texts.json";

export const manualCatalog = mergeTranslationBundles(
  interfaceTexts,
  mixingTexts,
  libraryTexts,
  settingsTexts
);
