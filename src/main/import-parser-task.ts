import { parseTemplateIngredientsFile, parseTemplateRecipesFile } from "./import-template-parser";
import type { RecipeSharePayload } from "../shared/contracts/recipe-exchange";
import type { IngredientRow } from "./db";
import type { ImportTemplateIngredientMetadata } from "../shared/application/import-template";
import {
  parseAtfFlavorStashFile,
  parseElrFlavorStashFile,
  parseVccFlavorStashCsv,
  type ImportFlavorCandidate
} from "./stash-import";
import { parseRecipeImportFile, type RecipeFileImportResult } from "./recipe-export";

export type ParsedIngredientImport = {
  rows: IngredientRow[];
  total: number;
  skipped: number;
};

export type ParsedExternalIngredientImport = {
  rows: ImportFlavorCandidate[];
  total: number;
  skipped: number;
};

export type ImportParserTask =
  | { kind: "stash-atf"; filePath: string }
  | { kind: "stash-elr"; filePath: string }
  | { kind: "stash-vcc"; filePath: string }
  | { kind: "recipe-file"; filePath: string }
  | { kind: "stash-template"; filePath: string }
  | { kind: "recipe-template"; filePath: string };

export type ImportParserMetrics = {
  durationMs: number;
  heapUsedBeforeBytes: number;
  heapUsedAfterBytes: number;
  peakRssBytes: number;
};

export type SerializedImportParserError = {
  name: string;
  message: string;
  stack: string | null;
};

export type ImportParserResponse =
  | { ok: true; result: unknown; metrics: ImportParserMetrics }
  | { ok: false; error: SerializedImportParserError; metrics: ImportParserMetrics };

export const isImportParserTask = (value: unknown): value is ImportParserTask => {
  if (!value || typeof value !== "object") return false;
  const task = value as { kind?: unknown; filePath?: unknown };
  return (
    ["stash-atf", "stash-elr", "stash-vcc", "recipe-file", "stash-template", "recipe-template"].includes(
      String(task.kind ?? "")
    ) &&
    typeof task.filePath === "string" &&
    task.filePath.trim().length > 0
  );
};

export const executeImportParserTask = async (task: ImportParserTask): Promise<unknown> => {
  switch (task.kind) {
    case "stash-template":
      return parseTemplateIngredientsFile(task.filePath);
    case "recipe-template":
      return parseTemplateRecipesFile(task.filePath);
    case "stash-atf":
      return parseAtfFlavorStashFile(task.filePath);
    case "stash-elr":
      return parseElrFlavorStashFile(task.filePath);
    case "stash-vcc":
      return parseVccFlavorStashCsv(task.filePath);
    case "recipe-file":
      return await parseRecipeImportFile(task.filePath);
  }
};

export type ImportParserResults = {
  "stash-atf": ParsedIngredientImport;
  "stash-elr": ParsedExternalIngredientImport;
  "stash-vcc": ParsedExternalIngredientImport;
  "recipe-file": RecipeFileImportResult;
  "stash-template": ParsedIngredientImport & {
    ignoredColumns: string[];
    metadata?: ImportTemplateIngredientMetadata[];
  };
  "recipe-template": { recipes: RecipeSharePayload[]; ignoredColumns: string[] };
};
