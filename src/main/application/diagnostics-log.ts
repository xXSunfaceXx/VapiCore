import fs from "node:fs/promises";
import path from "node:path";
import { createDebugLogFile } from "../debug-log-file";
import { createDiagnosticSanitizer } from "./diagnostics-privacy";
import { PRIVATE_DIRECTORY_MODE } from "../private-files";

export function createDiagnosticsLog(
  directory: string,
  verifyLocation?: () => Promise<void>,
  directories: { application?: string; profile?: string } = {}
) {
  const sanitizer = createDiagnosticSanitizer({ ...directories, logs: directory });
  let identity: { dev: number; ino: number } | null = null;
  const verifyDirectory = async () => {
    await verifyLocation?.();
    let stat = await fs.lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!stat && !identity) {
      await fs.mkdir(directory, { mode: PRIVATE_DIRECTORY_MODE });
      stat = await fs.lstat(directory);
    }
    if (
      !stat?.isDirectory() ||
      stat.isSymbolicLink() ||
      (identity && (identity.dev !== stat.dev || identity.ino !== stat.ino))
    )
      throw new Error("Diagnostic directory changed.");
    identity ??= { dev: stat.dev, ino: stat.ino };
  };
  const file = createDebugLogFile({
    path: path.join(directory, "vapicore-debug.log"),
    enabled: false,
    verifyDirectory
  });
  const write = (level: "INFO" | "WARN" | "ERROR", event: string, metadata?: unknown) => {
    if (!file.enabled) return;
    try {
      const tail = metadata === undefined ? "" : " | " + JSON.stringify(sanitizer.metadata(metadata));
      file.write(`${new Date().toISOString()} [${level}] ${sanitizer.text(event, 1200)}${tail}`);
    } catch {
      file.write(`${new Date().toISOString()} [WARN] diagnostic:record-unavailable`);
    }
  };
  return { file, write };
}
