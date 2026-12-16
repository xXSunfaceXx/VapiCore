import path from "node:path";
import { randomUUID } from "node:crypto";
import { createUserTranslationService, readTranslationFile } from "../user-translation-service";
import { writePrivateFileAtomic } from "../private-files";
import { exportPath } from "./exchange-files";
import {
  translateCatalog,
  isBundledLanguage,
  type TranslationScope
} from "../../shared/application/translation-catalog";
import { normalizeUiLanguageCode } from "../../shared/language";
import {
  translationPickSchema,
  translationTokenSchema,
  translationRemoveSchema,
  translationTemplateSchema,
  type TranslationFault,
  type TranslationPreview
} from "../../shared/application/translation-contract";
import type { TranslationSnapshot } from "../../shared/user-translations";

export class TranslationError extends Error {
  constructor(readonly code: TranslationFault) {
    super(code);
  }
}
export type TranslationPorts = {
  pickImport: (title: string) => Promise<string | null>;
  pickExport: (options: { title: string; name: string }) => Promise<string | null>;
};
export function createTranslationService(deps: {
  directory: string;
  access: <Value>(operation: () => Value | Promise<Value>) => Promise<Value>;
  language: () => string;
  ports?: TranslationPorts;
}) {
  const files = createUserTranslationService({ getDataDir: () => deps.directory });
  let epoch = 0;
  let working = false;
  let draft: { owner: number; preview: TranslationPreview; raw: unknown } | null = null;
  const receipts = new Map<string, string>();
  const owner = (value: number) => {
    if (!Number.isSafeInteger(value) || value < 1) throw new TranslationError("TRANSLATION_EXPIRED");
    return value;
  };
  const check = (captured: number) => {
    if (epoch !== captured) throw new TranslationError("TRANSLATION_EXPIRED");
  };
  const remember = (key: string, signature: string, snapshot: TranslationSnapshot) => {
    receipts.set(key, signature);
    while (receipts.size > 20) receipts.delete(receipts.keys().next().value!);
    return snapshot;
  };
  const repeat = (key: string, signature: string) => {
    const result = receipts.get(key);
    if (result && result !== signature) throw new TranslationError("TRANSLATION_CONFLICT");
    return result !== undefined;
  };
  const nativeText = (scope: TranslationScope, language: string, key: string) =>
    translateCatalog(scope, normalizeUiLanguageCode(language, "en"), key, {}, files.nativeTexts(language));
  const perform = async <Value>(action: (captured: number) => Promise<Value>) => {
    if (working) throw new TranslationError("TRANSLATION_BUSY");
    working = true;
    const captured = epoch;
    try {
      return await action(captured);
    } finally {
      if (epoch === captured) working = false;
    }
  };
  return {
    nativeText,
    snapshot: () => deps.access(() => files.snapshot(true)),
    available: async (language: string) =>
      isBundledLanguage(language) ||
      (await files.snapshot()).entries.some((entry) => entry.pack.language === language),
    pick: (ownerId: number, input: unknown) =>
      perform(async (captured) => {
        owner(ownerId);
        const request = translationPickSchema.parse(input);
        const title = await deps.access(async () => {
          check(captured);
          await files.snapshot(true);
          return nativeText("translations", deps.language(), "ui.translations.import");
        });
        if (!deps.ports) throw new TranslationError("TRANSLATION_UNAVAILABLE");
        const filename = await deps.ports.pickImport(title);
        if (!filename) return null;
        check(captured);
        if (!path.isAbsolute(filename) || path.extname(filename).toLowerCase() !== ".json")
          throw new TranslationError("TRANSLATION_INVALID");
        const raw = await readTranslationFile(filename);
        const entry = files.validate(raw);
        if (request.language && entry.pack.language !== request.language)
          throw new TranslationError("TRANSLATION_INVALID");
        return deps.access(async () => {
          check(captured);
          const snapshot = await files.snapshot(true);
          const previousRevision =
            snapshot.entries.find((item) => item.pack.language === entry.pack.language)?.revision ?? null;
          const preview = { token: randomUUID(), entry, previousRevision };
          draft = { owner: ownerId, preview, raw };
          return preview;
        });
      }),
    commit: (ownerId: number, input: unknown) =>
      deps.access(async () => {
        const { token } = translationTokenSchema.parse(input);
        const key = owner(ownerId) + ":" + token;
        const previous = repeat(key, "import");
        if (previous) return files.snapshot(true);
        if (!draft || draft.owner !== ownerId || draft.preview.token !== token)
          throw new TranslationError("TRANSLATION_EXPIRED");
        await files.install(draft.raw, draft.preview.previousRevision);
        draft = null;
        return remember(key, "import", await files.snapshot());
      }),
    discard: (ownerId: number, input: unknown) =>
      deps.access(() => {
        const { token } = translationTokenSchema.parse(input);
        if (draft?.owner !== owner(ownerId) || draft.preview.token !== token) return false;
        draft = null;
        return true;
      }),
    remove: (ownerId: number, input: unknown) =>
      deps.access(async () => {
        const request = translationRemoveSchema.parse(input);
        const key = owner(ownerId) + ":" + request.operationId;
        const signature = JSON.stringify([request.language, request.revision]);
        const previous = repeat(key, signature);
        if (previous) return files.snapshot(true);
        await files.remove(request.language, request.revision);
        return remember(key, signature, await files.snapshot());
      }),
    export: (input: unknown) =>
      perform(async (captured) => {
        const { language } = translationTemplateSchema.parse(input);
        const template = await deps.access(async () => {
          check(captured);
          await files.snapshot();
          return {
            pack: files.template(language),
            title: nativeText("translations", deps.language(), "ui.translations.export")
          };
        });
        if (!deps.ports) throw new TranslationError("TRANSLATION_UNAVAILABLE");
        const filename = await deps.ports.pickExport({
          title: template.title,
          name: `VapiCore-${language}.json`
        });
        if (!filename) return false;
        return deps.access(async () => {
          check(captured);
          let destination: string;
          try {
            destination = exportPath(filename, "json", deps.directory);
          } catch {
            throw new TranslationError("TRANSLATION_IO");
          }
          await writePrivateFileAtomic(destination, JSON.stringify(template.pack, null, 2) + "\n");
          return true;
        });
      }),
    reset: () => {
      epoch += 1;
      working = false;
      draft = null;
      receipts.clear();
    }
  };
}
