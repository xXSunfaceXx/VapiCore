import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { TranslationEntry, TranslationSnapshot } from "../../../shared/user-translations";
import type {
  TranslationPreview,
  TranslationRemoval
} from "../../../shared/application/translation-contract";
import { isBundledLanguage } from "../../../shared/language";
import type { Language } from "../../labels";
import { configureTranslations } from "../../translations/runtime";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

type Confirmation =
  | { kind: "import"; preview: TranslationPreview }
  | { kind: "remove"; entry: TranslationEntry; command: TranslationRemoval };
export function createTranslationStore(
  bridge: Pick<
    ProfileBridge,
    | "getTranslations"
    | "pickTranslation"
    | "commitTranslation"
    | "discardTranslation"
    | "removeTranslation"
    | "exportTranslationTemplate"
  >,
  language: () => Language,
  onLanguage: (language: Language) => void
) {
  const operation = createOperation();
  const [data, setData] = createSignal<TranslationSnapshot>({ entries: [], invalidFiles: 0 });
  const [loaded, setLoaded] = createSignal(false);
  const [confirmation, setConfirmation] = createSignal<Confirmation | null>(null);
  const [pending, setPending] = createSignal<Confirmation | null>(null);
  const [saved, setSaved] = createSignal<"imported" | "removed" | "saved" | null>(null);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    configureTranslations([]);
  });
  const reconcile = () => {
    if (!isBundledLanguage(language()) && !data().entries.some((entry) => entry.pack.language === language()))
      onLanguage("en");
  };
  const apply = (snapshot: TranslationSnapshot) => {
    if (disposed) return;
    setData(snapshot);
    configureTranslations(snapshot.entries);
    reconcile();
  };
  const read = async () => {
    apply(await unwrap(bridge.getTranslations()));
    if (!disposed) setLoaded(true);
  };
  const execute = async (request: Confirmation) => {
    setPending(request);
    try {
      const result =
        request.kind === "import"
          ? await unwrap(bridge.commitTranslation({ token: request.preview.token }))
          : await unwrap(bridge.removeTranslation(request.command));
      if (disposed) return;
      apply(result);
      setPending(null);
      setConfirmation(null);
      setSaved(request.kind === "import" ? "imported" : "removed");
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setConfirmation(null);
      }
      throw error;
    }
  };
  const active = () => operation.busy() || confirmation() !== null || pending() !== null;
  return {
    data,
    loaded,
    confirmation,
    pending,
    saved,
    active,
    reconcile,
    busy: operation.busy,
    error: operation.error,
    load: () => operation.runAction(read),
    pick: (requested?: Language) => {
      if (active()) return;
      setSaved(null);
      return operation.runAction(async () => {
        const preview = await unwrap(bridge.pickTranslation(requested ? { language: requested } : {}));
        if (preview && !disposed) setConfirmation({ kind: "import", preview });
      });
    },
    remove: (entry: TranslationEntry) => {
      if (active()) return;
      operation.clearError();
      setSaved(null);
      setConfirmation({
        kind: "remove",
        entry,
        command: { operationId: crypto.randomUUID(), language: entry.pack.language, revision: entry.revision }
      });
    },
    confirm: () =>
      operation.runAction(async () => {
        if (confirmation()) await execute(confirmation()!);
      }),
    cancel: () =>
      operation.runAction(async () => {
        if (pending()) return;
        const request = confirmation();
        if (request?.kind === "import")
          await unwrap(bridge.discardTranslation({ token: request.preview.token }));
        if (!disposed) setConfirmation(null);
      }),
    export: (target: Language) => {
      if (active()) return;
      setSaved(null);
      return operation.runAction(async () => {
        if ((await unwrap(bridge.exportTranslationTemplate({ language: target }))) && !disposed)
          setSaved("saved");
      });
    },
    retry: () =>
      operation.runAction(async () => {
        if (pending()) await execute(pending()!);
        else {
          setSaved(null);
          await read();
        }
      })
  };
}
export type TranslationStore = ReturnType<typeof createTranslationStore>;
