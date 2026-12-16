import { readBoundedFile } from "./bounded-file";
import { importFileLimitBytes } from "./import-limits";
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
  const ext = path.extname(filePath);
  const raw = readBoundedFile(filePath, importFileLimitBytes("recipe", ext)).toString("utf8");
  return parseRecipeImportText(raw, ext);
}
