import { parseUserError } from "../../shared/user-error";
import { classifyTemplateParseError } from "../import-template-parser";
import {
  buildImportTemplateCsv,
  type ImportTemplateIngredientMetadata
} from "../../shared/application/import-template";
import { ingredientFromQr } from "./ingredient-qr-values";
import { prepareTemplateIngredients } from "./template-import-values";
import { planTemplateStorage, applyTemplateStorage } from "./template-storage-import";
import { recipeFlavorId, recipeImportFlavors } from "./recipe-import-selection";
import { recipeImportEntry, planRecipeImport } from "./recipe-import-identity";
import { createRecipeFolderService } from "./recipe-folder-service";
import { detectedKindsSchema } from "./import-detection";
import { createRecipeQrService, type RecipeQrPorts } from "./recipe-qr-service";
import {
  recipeInputSchema,
  recipeInputRequestSchema,
  type RecipeInputProgress,
  type TextRecipeInput,
  type RecipeInputFailure
} from "../../shared/application/recipe-input-contract";
import type { RecipeImportPayload } from "../../shared/contracts/recipe-exchange";
import { readRecipeInput } from "./recipe-input";
import { writeAtfExportPair } from "../atf-export";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import type { IngredientRow } from "../../shared/types";
import { parseImportParserResult } from "../import-parser-contract";
import type { ImportParserTask } from "../import-parser-task";
import { buildExternalImportRows } from "../import-merge";
import { writePrivateFileAtomic } from "../private-files";
import { parseImportKindMismatch } from "../../shared/import-kind-mismatch";
import { readCalculatorDefaults } from "./calculator-state-service";
import { storageConflict } from "./storage-service";
import { hydrateCatalogSeed } from "./catalog-seed";
import { shareFromImport, importRecipeCommand } from "./exchange-values";
import { buildExchangeExport } from "./exchange-export";
import { inspectImportFile, exportPath } from "./exchange-files";
import { ExchangeError } from "./exchange-error";
import { openSavedLink } from "./saved-links";
import {
  pickExchangeSchema,
  isRecipeExchangeKind,
  saveImportTemplateSchema,
  exchangeChoiceSchema,
  resolveExchangeSchema,
  type ExchangeSelection,
  type ExchangePreview,
  exchangeTokenSchema,
  exchangePreviewSchema,
  commitExchangeSchema,
  exchangeExportSchema,
  type ExchangeKind
} from "../../shared/application/exchange-contract";
export type ExchangePorts = Partial<RecipeQrPorts> & {
  pickRecipeFolder?: (language: string) => Promise<string | null>;
  pickImport: (kind: ExchangeKind | "auto", language: string) => Promise<string | null>;
  readRecipeClipboard?: () => string | Promise<string>;
  parseText?: (text: string) => Promise<unknown>;
  detectFile?: (filename: string) => Promise<unknown>;
  parseFile: (task: ImportParserTask) => Promise<unknown>;
  pickExport: (request: { name: string; extension: string; language: string }) => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  cancelParsing?: () => void;
};
type Prepared = {
  token: string;
  database: VapiDB;
  generation: number;
  createdAt: number;
  filename: string;
  source?: "atf-url" | "elr-text" | "qr-image";
  failures?: RecipeInputFailure[];
  kind: ExchangeKind;
  ignoredColumns?: string[];
  templateMetadata?: ImportTemplateIngredientMetadata[];
  templateRows?: IngredientRow[];
  total: number;
  invalid: number;
  matchedAtf: number;
  unresolved: number;
  duplicates: number;
  rows: IngredientRow[];
  recipes: ReturnType<typeof recipeImportEntry>[];
};
export function createExchangeService(deps: {
  access: <Value>(operation: (database: VapiDB) => Value | Promise<Value>) => Promise<Value>;
  ports?: ExchangePorts;
  profileDirectory: string;
  catalogSeedPath?: string;
  language: () => string;
  readAtfRecipe?: (url: string, signal: AbortSignal) => Promise<RecipeImportPayload>;
}) {
  let prepared: Prepared | null = null;
  let choice: {
    token: string;
    database: VapiDB;
    generation: number;
    createdAt: number;
    filename: string;
    identity: string;
    candidates: ExchangeKind[];
  } | null = null;
  let generation = 0;
  let working = false;
  let inputProgress: RecipeInputProgress | null = null;
  let networkInput = false;
  let inputController: AbortController | null = null;
  const stopInput = () => {
    inputController?.abort();
    if (inputProgress?.phase === "running") inputProgress = { ...inputProgress, phase: "cancelled" };
  };
  const ports = () => {
    if (!deps.ports) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
    return deps.ports;
  };
  const reset = () => {
    stopInput();
    generation++;
    prepared = null;
    choice = null;
    folder.reset();
    qr.reset();
    deps.ports?.cancelParsing?.();
  };
  const current = (database: VapiDB, token: string) => {
    if (
      !prepared ||
      prepared.token !== token ||
      prepared.database !== database ||
      prepared.generation !== generation ||
      Date.now() - prepared.createdAt > 30 * 60 * 1000
    )
      throw new ExchangeError("EXCHANGE_EXPIRED");
    return prepared;
  };
  const revision = (
    db: VapiDB,
    headers: ReturnType<VapiDB["listRecipeImportHeaders"]>,
    ingredients: ReturnType<VapiDB["listIngredientMergeLookupRows"]>
  ) =>
    createHash("sha256")
      .update(
        JSON.stringify([
          ingredients,
          headers,
          db.getPackageManagementStatus(),
          db
            .listStorageContainers("insertion")
            .map(({ id, name, code, color }) => ({ id, name, code, color })),
          db.getCategoryCatalog(),
          readCalculatorDefaults(db)
        ])
      )
      .digest("hex");
  const templateStorage = (db: VapiDB, stage: Prepared) => {
    const metadata = stage.templateMetadata ?? [];
    // A physical location belongs to a bottle in a managed stash. A shared card can omit stock.
    const skipLocation =
      stage.source === "qr-image" &&
      Boolean(metadata[0]?.containerName) &&
      !stage.rows[0]?.stock_ml &&
      db.getPackageManagementStatus().enabled;
    return {
      ...planTemplateStorage(db, stage.rows, skipLocation ? [] : metadata, stage.token),
      skipLocation
    };
  };
  const preview = (db: VapiDB, stage: Prepared) => {
    let filtered: ReturnType<VapiDB["previewIngredientImport"]> | null;
    let storage: ReturnType<typeof templateStorage> | undefined;
    let skippedCategoryNames: string[] = [];
    try {
      if (stage.kind === "stash-template") {
        const mapped = prepareTemplateIngredients(
          db,
          stage.templateRows ?? stage.rows,
          stage.templateMetadata,
          stage.source === "qr-image" ? "qr" : "template"
        );
        skippedCategoryNames = mapped.skippedCategoryNames;
        stage.rows = mapped.rows;
        stage.matchedAtf = mapped.matchedAtf;
        stage.unresolved = mapped.unresolved;
        storage = templateStorage(db, stage);
        filtered = storage.filtered;
      } else filtered = isRecipeExchangeKind(stage.kind) ? null : db.previewIngredientImport(stage.rows);
    } catch (error) {
      if (stage.kind === "stash-template" && parseUserError(error)?.code === "IMPORT_FIELD_INVALID")
        throw new ExchangeError("EXCHANGE_TEMPLATE_VALUES_INVALID");
      throw error;
    }
    const headers = db.listRecipeImportHeaders();
    const ingredients = db.listIngredientMergeLookupRows();
    const plan = isRecipeExchangeKind(stage.kind)
      ? planRecipeImport(db, headers, ingredients, stage.recipes)
      : null;
    const eligible = plan?.eligible ?? [];
    return exchangePreviewSchema.parse({
      token: stage.token,
      kind: stage.kind,
      filename: stage.filename,
      ...(stage.ignoredColumns ? { ignoredColumns: stage.ignoredColumns } : {}),
      ...(storage?.filtered.rows.length && skippedCategoryNames.length ? { skippedCategoryNames } : {}),
      ...(storage?.filtered.rows.length && storage.skipLocation ? { skippedStorageLocation: true } : {}),
      ...(storage ? { storagePlan: storage.storagePlan, templatePackageCount: storage.packages.length } : {}),
      ...(stage.source ? { source: stage.source, failures: stage.failures ?? [] } : {}),
      revision: revision(db, headers, ingredients),
      total: stage.total,
      invalid: stage.invalid,
      eligible: filtered?.rows.length ?? eligible.length,
      skippedExisting: filtered?.skippedExisting ?? plan?.skippedExisting ?? 0,
      duplicates: stage.duplicates + (filtered?.skippedDuplicateInBatch ?? plan?.duplicates ?? 0),
      matchedAtf: stage.matchedAtf,
      unresolved: stage.unresolved,
      stockConfirmation:
        stage.kind !== "stash-template" &&
        db.getPackageManagementStatus().enabled &&
        (filtered?.stockCount ?? 0) > 0,
      stockCount: filtered?.stockCount ?? 0,
      stockMl: filtered?.stockMl ?? 0,
      existingNames: plan ? headers.filter((row) => !row.is_premix).map((row) => row.name) : [],
      ...(plan ? { recipeFlavors: recipeImportFlavors(ingredients, eligible) } : {}),
      recipes: eligible.map(({ data, index }) => ({
        index,
        name: data.recipe.name,
        flavors: data.lines.length,
        steepDays: data.recipe.steepDays ?? null
      }))
    });
  };
  const exclusive = async <Value>(operation: () => Promise<Value>) => {
    if (working) throw new ExchangeError("EXCHANGE_BUSY");
    working = true;
    try {
      return await operation();
    } finally {
      working = false;
    }
  };
  const qr = createRecipeQrService({
    access: deps.access,
    exclusive,
    ports,
    profileDirectory: deps.profileDirectory,
    language: deps.language,
    generation: () => generation
  });
  const folder = createRecipeFolderService({
    access: deps.access,
    exclusive,
    ports,
    generation: () => generation,
    language: deps.language,
    catalogSeedPath: deps.catalogSeedPath
  });
  const createStage = (database: VapiDB, filename: string, kind: ExchangeKind): Prepared => ({
    token: randomUUID(),
    database,
    generation,
    createdAt: Date.now(),
    filename,
    kind,
    total: 0,
    invalid: 0,
    matchedAtf: 0,
    unresolved: 0,
    duplicates: 0,
    rows: [],
    recipes: []
  });
  const parseSelected = async (
    captured: { database: VapiDB; generation: number },
    filename: string,
    kind: ExchangeKind,
    identity: string,
    valid: () => boolean = () => true
  ) => {
    if (identity !== inspectImportFile(filename, kind)) throw new ExchangeError("EXCHANGE_FILE_INVALID");
    let parsed: ReturnType<typeof parseImportParserResult>;
    try {
      parsed = parseImportParserResult(kind, await ports().parseFile({ kind, filePath: filename }));
    } catch (error) {
      if (parseImportKindMismatch(error)) throw new ExchangeError("EXCHANGE_WRONG_KIND");
      if (kind === "stash-template" || kind === "recipe-template")
        throw new ExchangeError(classifyTemplateParseError(error));
      throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
    }
    if (identity !== inspectImportFile(filename, kind)) throw new ExchangeError("EXCHANGE_FILE_INVALID");
    return deps.access((database) => {
      if (database !== captured.database || generation !== captured.generation || !valid())
        throw new ExchangeError("EXCHANGE_EXPIRED");
      hydrateCatalogSeed(database, deps.catalogSeedPath);
      const stage = createStage(database, path.basename(filename).slice(0, 512), kind);
      if (kind === "recipe-template") {
        const data = parseImportParserResult("recipe-template", parsed);
        stage.recipes = data.recipes.map((data) => recipeImportEntry(data));
        stage.total = data.recipes.length;
        stage.ignoredColumns = data.ignoredColumns;
      } else if (kind === "stash-template") {
        const data = parseImportParserResult("stash-template", parsed);
        stage.rows = data.rows;
        stage.total = data.total;
        stage.invalid = data.skipped;
        stage.ignoredColumns = data.ignoredColumns;
        stage.templateMetadata = data.metadata;
        stage.templateRows = data.rows;
      } else if (kind === "recipe-file") {
        const data = parseImportParserResult("recipe-file", parsed);
        stage.recipes = (Array.isArray(data) ? data : [data]).map((raw) =>
          recipeImportEntry(shareFromImport(raw), raw)
        );
        stage.total = stage.recipes.length;
        stage.invalid = stage.recipes.filter((row) => !row.data.lines.length).length;
        stage.recipes = stage.recipes.filter((row) => row.data.lines.length > 0);
      } else if (kind === "stash-atf") {
        const data = parseImportParserResult("stash-atf", parsed);
        stage.rows = data.rows;
        stage.total = data.total;
        stage.invalid = data.skipped;
      } else {
        const data = parseImportParserResult(kind, parsed);
        const matches = database.resolveAtfCatalogIdentities(data.rows);
        const merge = buildExternalImportRows(database.listIngredientMergeLookupRows(), data.rows, matches);
        stage.rows = merge.rows;
        stage.total = data.total;
        stage.invalid = data.skipped;
        stage.matchedAtf = merge.matchedAtf;
        stage.unresolved = merge.unresolved;
        stage.duplicates = merge.deduplicated;
      }
      if (!stage.rows.length && !stage.recipes.length) throw new ExchangeError("EXCHANGE_EMPTY");
      const ready = preview(database, stage);
      prepared = stage;
      choice = null;
      return ready;
    });
  };
  function pick(input: { kind: ExchangeKind }): Promise<ExchangePreview | null>;
  function pick(input: unknown): Promise<ExchangeSelection | null>;
  function pick(input: unknown): Promise<ExchangeSelection | null> {
    return exclusive(async () => {
      const { kind } = pickExchangeSchema.parse(input);
      const access = ports();
      const captured = await deps.access((database) => ({ database, generation, language: deps.language() }));
      const filename = await access.pickImport(kind, captured.language);
      if (!filename) return null;
      await deps.access((database) => {
        if (database !== captured.database || generation !== captured.generation)
          throw new ExchangeError("EXCHANGE_EXPIRED");
      });
      const identity = inspectImportFile(filename, kind);
      if (kind !== "auto") return parseSelected(captured, filename, kind, identity);
      if (!access.detectFile) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
      let candidates: ExchangeKind[];
      try {
        candidates = detectedKindsSchema.parse(await access.detectFile(filename));
      } catch {
        throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
      }
      if (identity !== inspectImportFile(filename, "auto")) throw new ExchangeError("EXCHANGE_FILE_INVALID");
      await deps.access((database) => {
        if (database !== captured.database || generation !== captured.generation)
          throw new ExchangeError("EXCHANGE_EXPIRED");
      });
      if (candidates.length === 1) return parseSelected(captured, filename, candidates[0]!, identity);
      return deps.access((database) => {
        if (database !== captured.database || generation !== captured.generation)
          throw new ExchangeError("EXCHANGE_EXPIRED");
        choice = { ...captured, token: randomUUID(), filename, identity, candidates, createdAt: Date.now() };
        prepared = null;
        return exchangeChoiceSchema.parse({
          token: choice.token,
          filename: path.basename(filename).slice(0, 512),
          candidates
        });
      });
    });
  }
  return {
    reset,
    isWorking: () => working,
    qr,
    folder,
    stopInput,
    stopNetworkInput: () => {
      if (networkInput) stopInput();
    },
    inputProgress: (input: unknown) =>
      deps.access(() => {
        const { requestId } = recipeInputRequestSchema.parse(input);
        return inputProgress?.requestId === requestId ? inputProgress : null;
      }),
    cancelInput: async (input: unknown) => {
      const { requestId } = recipeInputRequestSchema.parse(input);
      if (inputProgress?.requestId === requestId && inputProgress.phase === "running") {
        stopInput();
        deps.ports?.cancelParsing?.();
      }
      return null;
    },
    input: (input: unknown) =>
      exclusive(async () => {
        const parsed = recipeInputSchema.safeParse(input);
        if (!parsed.success) throw new ExchangeError("EXCHANGE_SOURCE_INVALID");
        const request = parsed.data;
        const controller = new AbortController();
        inputController = controller;
        networkInput = request.source === "atf-url";
        inputProgress = {
          requestId: request.requestId,
          source: request.source,
          phase: "running",
          total: request.source === "atf-url" ? request.urls.length : 1,
          completed: 0,
          failed: 0
        };
        try {
          const captured = await deps.access((database) => ({ database, generation }));
          const decoded =
            request.source === "qr-image"
              ? await deps.access((database) => qr.resolveInput(database, request.token, request.text))
              : null;
          networkInput = networkInput || decoded?.kind === "atf-url";
          const textRequest: TextRecipeInput | null =
            request.source !== "qr-image"
              ? request
              : decoded?.kind === "atf-url"
                ? { requestId: request.requestId, source: "atf-url", urls: [decoded.url] }
                : null;
          const data = textRequest
            ? await readRecipeInput({
                request: textRequest,
                signal: controller.signal,
                readAtf: async (url, signal) => {
                  if (!deps.readAtfRecipe) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
                  return deps.readAtfRecipe(url, signal);
                },
                readText: async (text) => {
                  const parse = ports().parseText;
                  if (!parse) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
                  return parse(text);
                },
                progress: (progress) => {
                  if (!controller.signal.aborted && inputProgress?.requestId === request.requestId)
                    inputProgress = { ...inputProgress, ...progress };
                }
              })
            : { recipes: [], failures: [] };
          if (controller.signal.aborted) return null;
          return await deps.access((database) => {
            if (controller.signal.aborted) return null;
            if (database !== captured.database || generation !== captured.generation)
              throw new ExchangeError("EXCHANGE_EXPIRED");
            hydrateCatalogSeed(database, deps.catalogSeedPath);
            const stage = createStage(
              database,
              request.source === "atf-url" ? "ATF" : request.source === "qr-image" ? "QR" : "ELR",
              decoded?.kind === "ingredient" ? "stash-template" : "recipe-file"
            );
            if (decoded?.kind === "ingredient") {
              const ingredient = decoded.payload;
              stage.templateRows = [ingredientFromQr(ingredient)];
              stage.templateMetadata = [
                {
                  rowIndex: 0,
                  densityProvided: ingredient.density !== undefined,
                  categoryNames: ingredient.categoryNames,
                  containerName: ingredient.containerName,
                  position: ingredient.position
                }
              ];
            } else {
              stage.recipes =
                decoded?.kind === "vapicore"
                  ? [recipeImportEntry(decoded.payload)]
                  : data.recipes
                      .map((raw) => recipeImportEntry(shareFromImport(raw), raw))
                      .filter((row) => row.data.lines.length > 0);
              stage.invalid = inputProgress!.total - stage.recipes.length;
              if (!stage.recipes.length) throw new ExchangeError("EXCHANGE_EMPTY");
            }
            stage.source = request.source;
            stage.failures = data.failures;
            stage.total = inputProgress!.total;
            if (decoded && decoded.kind !== "atf-url" && inputProgress)
              inputProgress = { ...inputProgress, completed: 1 };
            prepared = stage;
            choice = null;
            return preview(database, stage);
          });
        } catch (error) {
          if (controller.signal.aborted) return null;
          throw error;
        } finally {
          if (inputController === controller) {
            inputController = null;
            networkInput = false;
          }
          if (inputProgress?.requestId === request.requestId)
            inputProgress = { ...inputProgress, phase: controller.signal.aborted ? "cancelled" : "finished" };
        }
      }),
    pick,
    resolve: (input: unknown) =>
      exclusive(async () => {
        const request = resolveExchangeSchema.parse(input);
        const selected = await deps.access((database) => {
          if (
            !choice ||
            choice.token !== request.token ||
            choice.database !== database ||
            choice.generation !== generation ||
            Date.now() - choice.createdAt > 30 * 60 * 1000
          )
            throw new ExchangeError("EXCHANGE_EXPIRED");
          if (!choice.candidates.includes(request.kind)) throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
          return choice;
        });
        return parseSelected(
          selected,
          selected.filename,
          request.kind,
          selected.identity,
          () => choice === selected
        );
      }),
    read: (input: unknown) =>
      deps.access((db) => preview(db, current(db, exchangeTokenSchema.parse(input).token))),
    discard: (input: unknown) =>
      deps.access(() => {
        const { token } = exchangeTokenSchema.parse(input);
        if (prepared?.token === token) prepared = null;
        if (choice?.token === token) choice = null;
        qr.discard(token);
        return true;
      }),
    commit: (input: unknown) =>
      deps.access((db) => {
        const command = commitExchangeSchema.parse(input);
        const result = db.runIdempotentMutation("flat-file-import", command.operationId, command, () => {
          const stage = current(db, command.token);
          const view = preview(db, stage);
          if (view.revision !== command.revision) throw storageConflict();
          if (command.flavorSelection && !isRecipeExchangeKind(stage.kind))
            throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
          if (!isRecipeExchangeKind(stage.kind)) {
            if (command.recipes.length) throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
            if (view.stockConfirmation && !command.excludeStock)
              throw new ExchangeError("EXCHANGE_STOCK_CONFIRM");
            if (stage.kind === "stash-template" && command.excludeStock)
              throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
            const applied =
              stage.kind === "stash-template"
                ? applyTemplateStorage(db, templateStorage(db, stage))
                : db.importIngredientRows(stage.rows, command.excludeStock);
            return {
              imported: applied.imported,
              skipped:
                stage.invalid + stage.duplicates + applied.skippedExisting + applied.skippedDuplicateInBatch,
              excludedStockCount: applied.excludedStockCount,
              excludedStockMl: applied.excludedStockMl
            };
          }
          if (!command.recipes.length) throw new ExchangeError("EXCHANGE_EMPTY");
          const selectedRecipes = new Set(command.recipes.map((entry) => entry.index));
          const eligible = new Set(view.recipes.map((row) => row.index));
          if (command.recipes.some((entry) => !eligible.has(entry.index)))
            throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
          const available = new Set(
            view.recipeFlavors
              ?.filter((flavor) => flavor.recipes.some((index) => selectedRecipes.has(index)))
              .map((flavor) => flavor.id)
          );
          const chosen = new Set(command.flavorSelection?.ids ?? []);
          if ([...chosen].some((id) => !available.has(id)))
            throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
          for (const entry of command.recipes) {
            const { data: payload, originKey, folderKey } = stage.recipes[entry.index]!;
            const saved = db.importRecipeWithIngredients({
              ...importRecipeCommand(db, payload, entry.name, command.missingMode),
              ...(command.flavorSelection
                ? {
                    flavorActions: payload.lines.map((flavor, index) => ({
                      index,
                      stash: chosen.has(recipeFlavorId(flavor)) && command.flavorSelection!.addToStash,
                      wishlist: chosen.has(recipeFlavorId(flavor)) && command.flavorSelection!.addToWishlist
                    }))
                  }
                : {})
            });
            if (!saved) throw new Error("RECIPE_NAME_EXISTS");
            const savedId = JSON.stringify(saved.id);
            db.setAppState(originKey, savedId);
            db.setAppState(folderKey, savedId);
          }
          return {
            imported: command.recipes.length,
            skipped: stage.total - command.recipes.length,
            excludedStockCount: 0,
            excludedStockMl: 0
          };
        });
        if (prepared?.token === command.token) prepared = null;
        return result;
      }),
    saveTemplate: (input: unknown) =>
      exclusive(async () => {
        const command = saveImportTemplateSchema.parse(input);
        const access = ports();
        const captured = await deps.access((database) => ({ database, generation }));
        const output = buildImportTemplateCsv(command.kind, command.language);
        const destination = await access.pickExport({
          name: `VapiCore-${command.kind}-v1-${command.language}.csv`,
          extension: "csv",
          language: command.language
        });
        if (!destination) return false;
        return deps.access(async (database) => {
          if (database !== captured.database || generation !== captured.generation)
            throw new ExchangeError("EXCHANGE_EXPIRED");
          try {
            await writePrivateFileAtomic(exportPath(destination, "csv", deps.profileDirectory), output);
          } catch {
            throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
          }
          return true;
        });
      }),
    export: (input: unknown) =>
      exclusive(async () => {
        const command = exchangeExportSchema.parse(input);
        const access = ports();
        const captured = await deps.access((db) => {
          hydrateCatalogSeed(db, deps.catalogSeedPath);
          return {
            database: db,
            generation,
            language: deps.language(),
            output: buildExchangeExport(db, command)
          };
        });
        const destination = await access.pickExport({
          name: captured.output.basename + "." + captured.output.extension,
          extension: captured.output.extension,
          language: captured.language
        });
        if (!destination) return null;
        return deps.access(async (db) => {
          if (db !== captured.database || generation !== captured.generation)
            throw new ExchangeError("EXCHANGE_EXPIRED");
          try {
            if (captured.output.extension === "pair" && "csv" in captured.output) {
              const checked = exportPath(
                path.join(destination, "export.json"),
                "json",
                deps.profileDirectory
              );
              await writeAtfExportPair({
                directoryPath: path.dirname(checked),
                fileNamePrefix: captured.output.basename,
                json: captured.output.data,
                csv: captured.output.csv!
              });
            } else
              await writePrivateFileAtomic(
                exportPath(destination, captured.output.extension, deps.profileDirectory),
                captured.output.data
              );
          } catch {
            throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
          }
          return captured.output.result;
        });
      }),
    openShop: (input: unknown) =>
      deps.access((db) => openSavedLink(db, input, "shopping", (url) => ports().openExternal(url))),
    openIngredient: (input: unknown) =>
      deps.access((db) => openSavedLink(db, input, "ingredient", (url) => ports().openExternal(url)))
  };
}
