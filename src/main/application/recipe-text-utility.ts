import { importElrRecipeFromText } from "../recipe-export";
import { recipeTextSchema } from "../../shared/application/recipe-input-contract";
import { recipeExportPayloadSchema } from "../../shared/contracts/recipe-exchange";

const parent = process.parentPort;
if (!parent) throw new Error("Recipe text parser requires its parent process.");
parent.once("message", (event) => {
  try {
    const text = recipeTextSchema.parse(event.data);
    const result = recipeExportPayloadSchema.parse(importElrRecipeFromText(text));
    parent.postMessage({ ok: true, result });
  } catch {
    parent.postMessage({ ok: false });
  }
});
