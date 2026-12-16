import fs from "node:fs";
import path from "node:path";
import { importFileLimitBytes } from "../import-limits";
import { isRecipeExchangeKind, type ExchangeKind } from "../../shared/application/exchange-contract";
import { ExchangeError } from "./exchange-error";
export function inspectImportFile(filename: string, kind: ExchangeKind | "auto") {
  if (!path.isAbsolute(filename)) throw new ExchangeError("EXCHANGE_FILE_INVALID");
  const extension = path.extname(filename).toLowerCase();
  const limit = importFileLimitBytes(
    kind === "auto" || isRecipeExchangeKind(kind) ? "recipe" : "stash",
    extension
  );
  if (!limit || (["stash-vcc", "stash-template", "recipe-template"].includes(kind) && extension !== ".csv"))
    throw new ExchangeError("EXCHANGE_FILE_INVALID");
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new ExchangeError("EXCHANGE_FILE_INVALID");
    if (stat.size > limit) throw new ExchangeError("EXCHANGE_FILE_TOO_LARGE");
    if (stat.size <= 0) throw new ExchangeError("EXCHANGE_EMPTY");
    return JSON.stringify([
      fs.realpathSync(filename),
      stat.dev,
      stat.ino,
      stat.size,
      stat.mtimeMs,
      stat.ctimeMs
    ]);
  } catch (error) {
    if (error instanceof ExchangeError) throw error;
    throw new ExchangeError("EXCHANGE_FILE_INVALID");
  }
}
export function exportPath(filename: string, extension: string, profileDirectory: string) {
  if (!path.isAbsolute(filename)) throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
  const target = filename.toLowerCase().endsWith("." + extension) ? filename : filename + "." + extension;
  const resolved = path.join(fs.realpathSync(path.dirname(target)), path.basename(target));
  const relative = path.relative(fs.realpathSync(profileDirectory), resolved);
  if (!relative || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative)))
    throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false });
  if (stat && target !== filename) throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new ExchangeError("EXCHANGE_EXPORT_FAILED");
  return resolved;
}
