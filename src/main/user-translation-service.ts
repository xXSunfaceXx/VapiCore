import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { translationSource as english } from "../shared/application/translation-catalog";
import {
  flattenTranslationSource,
  TRANSLATION_MAX_BYTES,
  TRANSLATION_MAX_PACKS,
  translationContracts,
  translationLanguageSchema,
  translationPackSchema,
  archivedTranslationPackSchema,
  validateTranslationPack,
  type TranslationEntry,
  type TranslationPack,
  type TranslationSnapshot
} from "../shared/user-translations";
import { PRIVATE_DIRECTORY_MODE, PRIVATE_FILE_MODE } from "./private-files";

export class TranslationFileError extends Error {
  constructor(readonly reason: "invalid" | "io" | "limit" | "conflict") {
    super(`Translation operation failed: ${reason}`);
  }
}

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const missingFile = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

export const readTranslationFile = async (filePath: string): Promise<unknown> => {
  const initial = await fs.lstat(filePath);
  if (!initial.isFile() || initial.isSymbolicLink() || initial.size > TRANSLATION_MAX_BYTES)
    throw new TranslationFileError("invalid");
  const handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > TRANSLATION_MAX_BYTES) throw new TranslationFileError("invalid");
    const buffer = Buffer.alloc(TRANSLATION_MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const read = await handle.read(buffer, size, buffer.length - size, null);
      if (read.bytesRead === 0) break;
      size += read.bytesRead;
    }
    if (size > TRANSLATION_MAX_BYTES) throw new TranslationFileError("invalid");
    try {
      return JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size))
      ) as unknown;
    } catch {
      throw new TranslationFileError("invalid");
    }
  } finally {
    await handle.close();
  }
};

export const createUserTranslationService = (options: {
  getDataDir: () => string;
  source?: Record<string, unknown>;
}) => {
  const source = flattenTranslationSource(options.source ?? english);
  const sourceVersion = hash(source);
  let cache: { root: string; snapshot: TranslationSnapshot; invalidNames: Set<string> } | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const serialize = <Value>(operation: () => Promise<Value>): Promise<Value> => {
    const task = chain.catch(() => undefined).then(operation);
    chain = task;
    return task;
  };
  const rootPath = () => {
    const root = options.getDataDir();
    if (!root || !path.isAbsolute(root)) throw new TranslationFileError("io");
    return path.resolve(root);
  };
  const checkRoot = async (root: string) => {
    if (rootPath() !== root) throw new TranslationFileError("conflict");
    const stat = await fs.lstat(root);
    if (rootPath() !== root || !stat.isDirectory() || stat.isSymbolicLink())
      throw new TranslationFileError("conflict");
  };
  const directoryPath = (root: string) => path.join(root, "translations");
  const checkDirectory = async (root: string, create = false) => {
    await checkRoot(root);
    const directory = directoryPath(root);
    if (create) {
      try {
        await fs.mkdir(directory, { mode: PRIVATE_DIRECTORY_MODE });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new TranslationFileError("io");
    return directory;
  };
  const validate = (raw: unknown, stored = false): TranslationEntry => {
    try {
      const pack = translationPackSchema.parse(raw);
      if (Buffer.byteLength(JSON.stringify(pack)) > TRANSLATION_MAX_BYTES)
        throw new TranslationFileError("invalid");
      return { ...validateTranslationPack(pack, source, sourceVersion, stored), revision: hash(pack) };
    } catch {
      throw new TranslationFileError("invalid");
    }
  };
  const load = async (root: string): Promise<TranslationSnapshot> => {
    await checkRoot(root);
    if (cache?.root === root) return cache.snapshot;
    const entries: TranslationEntry[] = [];
    const invalidNames = new Set<string>();
    let invalidFiles = 0;
    let directory: string;
    try {
      directory = await checkDirectory(root);
    } catch (error) {
      if (!missingFile(error)) throw error;
      cache = { root, snapshot: { entries, invalidFiles }, invalidNames };
      return cache.snapshot;
    }
    const files = (await fs.readdir(directory, { withFileTypes: true })).filter((entry) =>
      entry.name.endsWith(".json")
    );
    for (const file of files.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!file.isFile() || (entries.length >= TRANSLATION_MAX_PACKS && file.name !== "es.json")) {
        invalidFiles += 1;
        invalidNames.add(file.name);
        continue;
      }
      try {
        const pack = archivedTranslationPackSchema.parse(
          await readTranslationFile(path.join(directory, file.name))
        );
        if (file.name !== `${pack.language}.json`) throw new TranslationFileError("invalid");
        if (pack.language === "es") continue;
        if (entries.length >= TRANSLATION_MAX_PACKS) throw new TranslationFileError("limit");
        const entry = validate(pack, true);
        entries.push(entry);
      } catch {
        invalidFiles += 1;
        invalidNames.add(file.name);
      }
    }
    await checkRoot(root);
    cache = { root, snapshot: { entries, invalidFiles }, invalidNames };
    return cache.snapshot;
  };
  const verifyRevision = async (root: string, language: string, expected: string | null) => {
    const conflict = (): never => {
      cache = null;
      throw new TranslationFileError("conflict");
    };
    let current: unknown;
    try {
      current = await readTranslationFile(path.join(directoryPath(root), `${language}.json`));
    } catch (error) {
      if (missingFile(error) && expected === null) return;
      if (
        error instanceof TranslationFileError &&
        expected === null &&
        cache?.invalidNames.has(`${language}.json`)
      )
        return;
      return conflict();
    }
    let actual: string;
    try {
      actual = validate(current, true).revision;
    } catch {
      if (expected === null && cache?.invalidNames.has(`${language}.json`)) return;
      return conflict();
    }
    if (actual !== expected) conflict();
  };
  const publish = async (root: string, pack: TranslationPack) => {
    const directory = await checkDirectory(root, true);
    const temporary = path.join(directory, `.translation-${randomUUID()}.tmp`);
    const handle = await fs.open(temporary, "wx", PRIVATE_FILE_MODE);
    try {
      try {
        await handle.writeFile(JSON.stringify(pack));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await checkRoot(root);
      await fs.rename(temporary, path.join(directory, `${pack.language}.json`));
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
  };
  return {
    snapshot: (refresh = false) =>
      serialize(() => {
        if (refresh) cache = null;
        return load(rootPath());
      }),
    validate,
    template: (languageRaw: string) => {
      const language = translationLanguageSchema.parse(languageRaw);
      return {
        format: "vapicore-translation",
        version: 1,
        language,
        name: new Intl.DisplayNames([language], { type: "language" }).of(language) ?? language,
        sourceVersion,
        texts: Object.fromEntries(
          [...translationContracts(source, language)].map(([key, contract]) => [key, contract.source])
        )
      } satisfies TranslationPack;
    },
    install: (raw: unknown, expectedRevision: string | null, expectedRoot = rootPath()) =>
      serialize(async () => {
        const entry = validate(raw);
        const snapshot = await load(expectedRoot);
        const existing = snapshot.entries.find((item) => item.pack.language === entry.pack.language);
        if ((existing?.revision ?? null) !== expectedRevision) throw new TranslationFileError("conflict");
        if (!existing && snapshot.entries.length >= TRANSLATION_MAX_PACKS)
          throw new TranslationFileError("limit");
        await verifyRevision(expectedRoot, entry.pack.language, expectedRevision);
        await publish(expectedRoot, translationPackSchema.parse(raw));
        const invalidNames = new Set(cache?.invalidNames);
        invalidNames.delete(`${entry.pack.language}.json`);
        cache = {
          root: expectedRoot,
          snapshot: {
            invalidFiles: invalidNames.size,
            entries: [...snapshot.entries.filter((item) => item.pack.language !== entry.pack.language), entry]
          },
          invalidNames
        };
      }),
    remove: (language: string, revision: string, expectedRoot = rootPath()) =>
      serialize(async () => {
        translationLanguageSchema.parse(language);
        const snapshot = await load(expectedRoot);
        const existing = snapshot.entries.find((entry) => entry.pack.language === language);
        if (!existing || existing.revision !== revision) throw new TranslationFileError("conflict");
        const directory = await checkDirectory(expectedRoot);
        await verifyRevision(expectedRoot, language, revision);
        await fs.unlink(path.join(directory, `${language}.json`));
        cache = {
          root: expectedRoot,
          snapshot: { ...snapshot, entries: snapshot.entries.filter((entry) => entry !== existing) },
          invalidNames: new Set(cache?.invalidNames)
        };
      }),
    nativeTexts: (language: string) =>
      cache && options.getDataDir() && cache.root === path.resolve(options.getDataDir())
        ? (cache.snapshot.entries.find((entry) => entry.pack.language === language)?.pack.texts ?? {})
        : {}
  };
};
