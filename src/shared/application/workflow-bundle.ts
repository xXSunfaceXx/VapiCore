import { mergeTranslationBundles } from "./translation-bundle";
import shopping from "../../renderer/application/shopping/texts.json";
import lists from "../../renderer/application/lists/texts.json";
import metadata from "../../renderer/application/metadata-texts.json";
import picker from "../../renderer/application/picker-texts.json";
import defaults from "../../renderer/application/defaults-texts.json";
import originals from "../../renderer/application/original-texts.json";
import calculator from "../../renderer/application/calculator-texts.json";
import premix from "../../renderer/application/premix-texts.json";
import additions from "./workflow-additions.json";

export type WorkflowKey =
  | keyof typeof shopping.de
  | keyof typeof lists.de
  | keyof typeof metadata.de
  | keyof typeof picker.de
  | keyof typeof defaults.de
  | keyof typeof premix.de
  | keyof typeof calculator.de
  | keyof typeof originals.de
  | keyof typeof additions.de;

export const workflowBundle = mergeTranslationBundles(
  shopping,
  lists,
  metadata,
  picker,
  defaults,
  originals,
  calculator,
  premix,
  additions
);
