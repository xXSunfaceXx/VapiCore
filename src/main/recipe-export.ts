import fs from "fs";
import path from "path";
import type { RecipeFileImportResult } from "../shared/contracts/recipe-exchange";
import { parseRecipeImportText } from "./recipe-import-parsers";

export {
  parseRecipeExportPayload,
  parseRecipeImportPayload,
  parseRecipeSharePayload,
  recipeArchivePayloadSchema,
  recipeExportLineSchema,
  recipeExportPayloadSchema,
  recipeFileImportResultSchema,
  recipeImportPayloadSchema,
  recipeShareLineSchema,
  recipeSharePayloadSchema,
  type RecipeArchivePayload,
  type RecipeExportLine,
  type RecipeExportPayload,
  type RecipeFileImportResult,
  type RecipeImportPayload,
  type RecipeSharePayload
} from "../shared/contracts/recipe-exchange";

export { importElrRecipeFromText } from "./recipe-import-parsers";
export { importAtfRecipeFromUrl } from "./atf-recipe-import";

export async function parseRecipeImportFile(filePath: string): Promise<RecipeFileImportResult> {
  const raw = await fs.promises.readFile(filePath, "utf8");
  return parseRecipeImportText(raw, path.extname(filePath));
}
