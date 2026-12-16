import fs from "node:fs/promises";
import path from "node:path";
import { recipeFileFingerprint } from "./recipe-import-identity";
import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import { parseImportParserResult } from "../import-parser-contract";
import {
  RECIPE_FOLDER_CHUNK_SIZE,
  RECIPE_FOLDER_MAX_FILES,
  recipeFolderStateSchema,
  recipeFolderStepSchema,
  recipeFolderTokenSchema,
  type RecipeFolderOptions,
  type RecipeFolderState
} from "../../shared/application/recipe-folder-contract";
import { ExchangeError } from "./exchange-error";
import type { ExchangePorts } from "./exchange-service";
import { inspectImportFile } from "./exchange-files";
import { importRecipeCommand, shareFromImport } from "./exchange-values";
import { hydrateCatalogSeed } from "./catalog-seed";
import { readCalculatorDefaults } from "./calculator-state-service";
import { storageConflict } from "./storage-service";
import { recordRecipeFolderReceipt, restoreRecipeFolderReceipt } from "./recipe-folder-receipts";

type Source = { filename: string; identity: string | null; error: ExchangeError["code"] | null };
type Row = { fingerprint: string; data: ReturnType<typeof shareFromImport> };
type Job = {
  database: VapiDB;
  generation: number;
  touchedAt: number;
  folder: string;
  identity: string;
  sources: Source[];
  view: RecipeFolderState;
  options: RecipeFolderOptions | null;
  defaults: string;
  cache: { file: number; rows: Row[]; offset: number } | null;
  cancelled: boolean;
  parsing: boolean;
};
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function directoryIdentity(directory: string) {
  if (!path.isAbsolute(directory)) throw new ExchangeError("EXCHANGE_FILE_INVALID");
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new ExchangeError("EXCHANGE_FILE_INVALID");
  return JSON.stringify([await fs.realpath(directory), stat.dev, stat.ino]);
}

export function createRecipeFolderService(deps: {
  access: <Value>(operation: (database: VapiDB) => Value | Promise<Value>) => Promise<Value>;
  exclusive: <Value>(operation: () => Promise<Value>) => Promise<Value>;
  ports: () => ExchangePorts;
  generation: () => number;
  language: () => string;
  catalogSeedPath?: string;
}) {
  let job: Job | null = null;
  const snapshot = (stage: Job) => recipeFolderStateSchema.parse(stage.view);
  const current = (database: VapiDB, token: string) => {
    if (
      !job ||
      job.view.token !== token ||
      job.database !== database ||
      job.generation !== deps.generation() ||
      Date.now() - job.touchedAt > 30 * 60 * 1000
    )
      throw new ExchangeError("EXCHANGE_EXPIRED");
    return job;
  };
  const cancel = (stage: Job) => {
    if (stage.view.phase === "complete") return;
    stage.cancelled = true;
    stage.view.phase = "cancelled";
    if (stage.parsing) deps.ports().cancelParsing?.();
  };
  return {
    reset: () => {
      if (job) cancel(job);
      job = null;
    },
    pick: () =>
      deps.exclusive(async () => {
        const picker = deps.ports().pickRecipeFolder;
        if (!picker) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
        const captured = await deps.access((database) => ({
          database,
          generation: deps.generation(),
          language: deps.language()
        }));
        const selected = await picker(captured.language);
        if (!selected) return null;
        const identity = await directoryIdentity(selected);
        const folder = await fs.realpath(selected);
        const sources: Source[] = [];
        let ignoredFiles = 0;
        const directory = await fs.opendir(folder);
        for await (const entry of directory) {
          if (!/\.(json|csv)$/i.test(entry.name) || entry.isDirectory()) {
            ignoredFiles++;
            continue;
          }
          if (sources.length >= RECIPE_FOLDER_MAX_FILES) throw new ExchangeError("EXCHANGE_BATCH_TOO_LARGE");
          const filename = path.join(folder, entry.name);
          let identity: string | null = null;
          let error: ExchangeError["code"] | null = null;
          try {
            identity = inspectImportFile(filename, "recipe-file");
          } catch (caught) {
            error = caught instanceof ExchangeError ? caught.code : "EXCHANGE_FILE_INVALID";
          }
          sources.push({ filename, identity, error });
        }
        sources.sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0));
        if (!sources.length) throw new ExchangeError("EXCHANGE_EMPTY");
        if (identity !== (await directoryIdentity(selected)))
          throw new ExchangeError("EXCHANGE_FILE_INVALID");
        return deps.access((database) => {
          if (database !== captured.database || captured.generation !== deps.generation())
            throw new ExchangeError("EXCHANGE_EXPIRED");
          if (job) cancel(job);
          job = {
            ...captured,
            folder,
            identity,
            sources,
            touchedAt: Date.now(),
            cancelled: false,
            parsing: false,
            options: null,
            defaults: digest(readCalculatorDefaults(database)),
            cache: null,
            view: {
              token: randomUUID(),
              folder: path.basename(folder).slice(0, 512),
              phase: "ready",
              step: 0,
              imported: 0,
              skipped: 0,
              renamed: 0,
              ignoredFiles,
              files: sources.map((source) => ({
                name: path.basename(source.filename).slice(0, 512),
                status: "pending",
                imported: 0,
                skipped: 0,
                renamed: 0,
                error: null
              }))
            }
          };
          return snapshot(job);
        });
      }),
    read: (input: unknown) =>
      deps.access((database) => snapshot(current(database, recipeFolderTokenSchema.parse(input).token))),
    cancel: (input: unknown) =>
      deps.access((database) => {
        const stage = current(database, recipeFolderTokenSchema.parse(input).token);
        cancel(stage);
        return snapshot(stage);
      }),
    step: (input: unknown) =>
      deps.exclusive(async () => {
        const command = recipeFolderStepSchema.parse(input);
        // Receipts precede file/session checks. A lost response never imports an already saved chunk again.
        const receipt = await deps.access((database) => {
          const stored = database.readIdempotentMutation("recipe-folder", command.operationId, command);
          return stored ? restoreRecipeFolderReceipt(database, stored.result) : null;
        });
        if (receipt) return receipt;
        const stage = await deps.access((database) => {
          const value = current(database, command.token);
          if (command.step !== value.view.step) throw new ExchangeError("EXCHANGE_EXPIRED");
          if (value.options && digest(value.options) !== digest(command.options))
            throw new ExchangeError("EXCHANGE_EXPIRED");
          value.options = command.options;
          return value;
        });
        if (stage.cancelled || stage.view.phase === "complete") return snapshot(stage);
        const file = stage.view.files.findIndex(
          (row) => row.status === "pending" || row.status === "running"
        );
        if (file < 0) throw new ExchangeError("EXCHANGE_EXPIRED");
        const source = stage.sources[file]!;
        let failure: ExchangeError["code"] | null = null;
        try {
          if (source.error) throw new ExchangeError(source.error);
          if (
            stage.identity !== (await directoryIdentity(stage.folder)) ||
            !source.identity ||
            source.identity !== inspectImportFile(source.filename, "recipe-file")
          )
            throw new ExchangeError("EXCHANGE_FILE_INVALID");
          if (!stage.cache || stage.cache.file !== file) {
            stage.parsing = true;
            const parsed = parseImportParserResult(
              "recipe-file",
              await deps.ports().parseFile({ kind: "recipe-file", filePath: source.filename })
            );
            const rows = (Array.isArray(parsed) ? parsed : [parsed]).map((payload) => {
              const data = shareFromImport(payload);
              if (!data.lines.length) throw new ExchangeError("EXCHANGE_EMPTY");
              return { data, fingerprint: recipeFileFingerprint(payload, data) };
            });
            if (!rows.length) throw new ExchangeError("EXCHANGE_EMPTY");
            stage.cache = { file, rows, offset: 0 };
          }
          if (source.identity !== inspectImportFile(source.filename, "recipe-file"))
            throw new ExchangeError("EXCHANGE_FILE_INVALID");
        } catch (error) {
          failure = error instanceof ExchangeError ? error.code : "EXCHANGE_FORMAT_INVALID";
        } finally {
          stage.parsing = false;
        }
        return deps.access((database) => {
          if (current(database, command.token) !== stage) throw new ExchangeError("EXCHANGE_EXPIRED");
          if (stage.cancelled) return snapshot(stage);
          const defaults = readCalculatorDefaults(database);
          if (stage.defaults !== digest(defaults)) throw storageConflict();
          if (!failure) {
            try {
              if (source.identity !== inspectImportFile(source.filename, "recipe-file"))
                failure = "EXCHANGE_FILE_INVALID";
            } catch {
              failure = "EXCHANGE_FILE_INVALID";
            }
          }
          const offset = stage.cache?.offset ?? 0;
          const rows = stage.cache?.rows.slice(offset, offset + RECIPE_FOLDER_CHUNK_SIZE) ?? [];
          let committed: RecipeFolderState | undefined;
          const result = database.runIdempotentMutation("recipe-folder", command.operationId, command, () => {
            const next = snapshot(stage);
            const row = next.files[file]!;
            next.step++;
            if (failure) {
              row.status = "failed";
              row.error = failure;
            } else {
              hydrateCatalogSeed(database, deps.catalogSeedPath);
              const saved = database.importRecipeFolderChunk(
                rows.map(({ fingerprint, data }) => ({
                  fingerprint,
                  command: {
                    ...importRecipeCommand(database, data, data.recipe.name, "recipe-only", defaults),
                    flavorActions: data.lines.map((_, index) => ({
                      index,
                      stash: command.options.addToStash,
                      wishlist: command.options.addToWishlist
                    }))
                  }
                }))
              );
              for (const key of ["imported", "skipped", "renamed"] as const) {
                row[key] += saved[key];
                next[key] += saved[key];
              }
              row.status = offset + rows.length >= stage.cache!.rows.length ? "done" : "running";
            }
            next.phase = next.files.every((entry) => entry.status === "done" || entry.status === "failed")
              ? "complete"
              : "running";
            committed = recipeFolderStateSchema.parse(next);
            return recordRecipeFolderReceipt(database, stage.view, committed, file);
          });
          stage.view = committed ?? restoreRecipeFolderReceipt(database, result);
          stage.touchedAt = Date.now();
          if (stage.cache && stage.view.files[file]!.status === "running") stage.cache.offset += rows.length;
          else stage.cache = null;
          return snapshot(stage);
        });
      })
  };
}
