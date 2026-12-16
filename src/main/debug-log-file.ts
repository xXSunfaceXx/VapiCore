import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import type { FileHandle } from "node:fs/promises";
import { PRIVATE_DIRECTORY_MODE, PRIVATE_FILE_MODE } from "./private-files";
import { setPrivateMode, setPrivateHandleMode } from "./private-permissions";

export const MAX_LOG_BYTES = 5 * 1024 * 1024;
export const MAX_LOG_RECORD_BYTES = 32 * 1024;
export const MAX_LOG_QUEUE_BYTES = 512 * 1024;
export const MAX_LOG_TAIL_BYTES = 512 * 1024;
export type LogFileStatus = "disabled" | "opening" | "ready" | "failed";

type Generation = {
  path: string;
  enabled: boolean;
  status: LogFileStatus;
  handle: FileHandle | null;
  bytes: number;
};

type DebugLogFileOptions = {
  path: string;
  enabled: boolean;
  customDirectory?: boolean;
  maxBytes?: number;
  maxQueueBytes?: number;
  openFile?: typeof fs.open;
  onFailure?: (code: string) => void;
  verifyDirectory?: () => Promise<void>;
};

const regularLog = async (filePath: string) => {
  const stat = await fs.lstat(filePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1))
    throw new Error("Unsafe log file.");
  return stat;
};
const noFollow = constants.O_NOFOLLOW ?? 0;

const errorCode = (error: unknown) => {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return /^[A-Z][A-Z0-9_]{1,39}$/.test(code) ? code : "LOG_IO_FAILED";
};

export const boundLogRecord = (line: string, maxBytes = MAX_LOG_RECORD_BYTES) => {
  const suffix = " [record truncated]\n";
  const record = Buffer.from(`${line.replace(/\n+$/, "")}\n`);
  if (record.length <= maxBytes) return record;
  const prefix = record
    .subarray(0, Math.max(0, maxBytes - Buffer.byteLength(suffix)))
    .toString("utf8")
    .replace(/\uFFFD$/, "");
  return Buffer.from(`${prefix}${suffix}`);
};

export const readBoundedLogTail = async (filePath: string, maxLinesRaw?: number) => {
  const maxLines = Math.min(5000, Math.max(40, Math.trunc(Number(maxLinesRaw) || 400)));
  let handle: FileHandle;
  try {
    await regularLog(filePath);
    handle = await fs.open(filePath, constants.O_RDONLY | noFollow);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return "";
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("Log path is not a regular file.");
    let position = stat.size;
    let total = 0;
    let lineCount = 0;
    const chunks: Buffer[] = [];
    while (position > 0 && total < MAX_LOG_TAIL_BYTES && lineCount <= maxLines) {
      const length = Math.min(16 * 1024, position, MAX_LOG_TAIL_BYTES - total);
      position -= length;
      const chunk = Buffer.alloc(length);
      const { bytesRead } = await handle.read(chunk, 0, length, position);
      const received = chunk.subarray(0, bytesRead);
      chunks.unshift(received);
      total += length;
      for (const byte of received) if (byte === 10) lineCount += 1;
    }
    let text = Buffer.concat(chunks).toString("utf8");
    if (position > 0) {
      const firstNewline = text.indexOf("\n");
      text = firstNewline < 0 ? "" : text.slice(firstNewline + 1);
    }
    const lines = text.replace(/\n$/, "").split(/\r?\n/);
    const truncated = position > 0 || lines.length > maxLines;
    return `${truncated ? "[Log excerpt truncated: line/byte limit]\n" : ""}${lines.slice(-maxLines).join("\n")}`;
  } finally {
    await handle.close();
  }
};

export const createDebugLogFile = (options: DebugLogFileOptions) => {
  const maxBytes = Math.max(128, options.maxBytes ?? MAX_LOG_BYTES);
  const maxQueueBytes = options.maxQueueBytes ?? MAX_LOG_QUEUE_BYTES;
  const openFile = options.openFile ?? fs.open;
  let queue = Promise.resolve();
  let queuedBytes = 0;
  let queuedEntries = 0;
  let droppedEntries = 0;
  const generation = (filePath: string, enabled: boolean): Generation => ({
    path: filePath,
    enabled,
    status: enabled ? "opening" : "disabled",
    handle: null,
    bytes: 0
  });
  let current = generation(options.path, options.enabled);

  const enqueue = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = queue.then(operation);
    queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };

  const closeHandle = async (target: Generation) => {
    const handle = target.handle;
    target.handle = null;
    if (handle) await handle.close();
  };

  const fail = async (target: Generation, error: unknown) => {
    const alreadyFailed = target.status === "failed";
    target.status = "failed";
    await closeHandle(target).catch(() => undefined);
    if (!alreadyFailed) {
      try {
        options.onFailure?.(errorCode(error));
      } catch {
        return;
      }
    }
  };

  const prepare = async (target: Generation) => {
    await options.verifyDirectory?.();
    const directory = path.dirname(target.path);
    await fs.mkdir(directory, { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
    if (!options.customDirectory) await setPrivateMode(directory, PRIVATE_DIRECTORY_MODE);
  };

  const open = async (target: Generation) => {
    if (target.handle) return;
    await prepare(target);
    await regularLog(target.path);
    target.handle = await openFile(
      target.path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | noFollow,
      PRIVATE_FILE_MODE
    );
    const stat = await target.handle.stat();
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("Log path is not a regular file.");
    await setPrivateHandleMode(target.handle, target.path);
    target.bytes = stat.size;
    target.status = "ready";
  };

  const rotate = async (target: Generation) => {
    await closeHandle(target);
    await options.verifyDirectory?.();
    for (const filePath of [target.path, ...[1, 2, 3].map((index) => `${target.path}.${index}`)])
      await regularLog(filePath);
    for (let index = 3; index >= 1; index -= 1) {
      const source = index === 1 ? target.path : `${target.path}.${index - 1}`;
      const destination = `${target.path}.${index}`;
      await fs.rm(destination, { force: true });
      try {
        await fs.rename(source, destination);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    }
    await open(target);
  };

  const start = (target: Generation) =>
    enqueue(async () => {
      try {
        await open(target);
        if (target.bytes > maxBytes) await rotate(target);
      } catch (error) {
        await fail(target, error);
      }
    });

  if (current.enabled) void start(current);

  return {
    get path() {
      return current.path;
    },
    get enabled() {
      return current.enabled;
    },
    get status() {
      return current.status;
    },
    get droppedEntries() {
      return droppedEntries;
    },
    write(line: string) {
      const target = current;
      if (!target.enabled) return;
      const record = boundLogRecord(line, Math.min(MAX_LOG_RECORD_BYTES, maxBytes));
      if (
        target.status === "failed" ||
        queuedBytes + record.length > maxQueueBytes ||
        queuedEntries >= 2000
      ) {
        droppedEntries += 1;
        return;
      }
      queuedBytes += record.length;
      queuedEntries += 1;
      void enqueue(async () => {
        try {
          if (target.status === "failed") {
            droppedEntries += 1;
            return;
          }
          await open(target);
          await options.verifyDirectory?.();
          const visible = await regularLog(target.path);
          const opened = await target.handle!.stat();
          if (!visible || opened.dev !== visible.dev || opened.ino !== visible.ino)
            throw new Error("Log file changed.");
          if (target.bytes + record.length > maxBytes) await rotate(target);
          await target.handle!.writeFile(record);
          target.bytes += record.length;
        } catch (error) {
          droppedEntries += 1;
          await fail(target, error);
        } finally {
          queuedBytes -= record.length;
          queuedEntries -= 1;
        }
      });
    },
    configure(filePath: string, enabled: boolean) {
      if (current.path === filePath && current.enabled === enabled && current.status !== "failed") return;
      const previous = current;
      current = generation(filePath, enabled);
      void enqueue(async () => {
        try {
          await closeHandle(previous);
        } catch (error) {
          await fail(previous, error);
        }
      });
      if (enabled) void start(current);
    },
    clear() {
      const target = current;
      return enqueue(async () => {
        try {
          await closeHandle(target);
          await prepare(target);
          await regularLog(target.path);
          target.handle = await openFile(
            target.path,
            constants.O_RDWR | constants.O_CREAT | noFollow,
            PRIVATE_FILE_MODE
          );
          const stat = await target.handle.stat();
          if (!stat.isFile() || stat.nlink !== 1) throw new Error("Unsafe log file.");
          await target.handle.truncate(0);
          await setPrivateHandleMode(target.handle, target.path);
          await target.handle.sync();
          await closeHandle(target);
          target.bytes = 0;
          target.status = target.enabled ? "opening" : "disabled";
          if (target.enabled) await open(target);
          return true;
        } catch (error) {
          await fail(target, error);
          return false;
        }
      });
    },
    readTail(maxLines?: number) {
      const filePath = current.path;
      return enqueue(async () => {
        await options.verifyDirectory?.();
        return readBoundedLogTail(filePath, maxLines);
      });
    },
    flush: () => queue,
    close() {
      const target = current;
      target.enabled = false;
      return enqueue(async () => {
        try {
          await closeHandle(target);
          target.status = "disabled";
        } catch (error) {
          await fail(target, error);
        }
      });
    }
  };
};
