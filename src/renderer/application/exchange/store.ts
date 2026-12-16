import { decodeRecipeQrImage } from "./qr-decoder";
import type { RecipeInput, RecipeInputProgress } from "../../../shared/application/recipe-input-contract";
import { createMemo, createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { isRecipeExchangeKind } from "../../../shared/application/exchange-contract";
import type {
  ExchangeKind,
  ExchangeChoice,
  ExchangeSelection,
  ExchangePreview,
  ExchangeCommand,
  ExchangeResult,
  ExchangeExport
} from "../../../shared/application/exchange-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
export const recipeNameKey = (name: string) => name.trim().normalize("NFC").toLocaleLowerCase("en-US");
export function createExchangeStore(
  bridge: ProfileBridge,
  onCommitted: () => Promise<void>,
  decodeQr = decodeRecipeQrImage
) {
  const operation = createOperation();
  let disposed = false;
  const discard = (token: string) => {
    void bridge.discardExchange({ token }).catch(() => {});
  };
  let decoder: AbortController | null = null;
  let inputId: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  const [progress, setProgress] = createSignal<RecipeInputProgress | null>(null);
  const [controlError, setControlError] = createSignal(false);
  const stopPolling = () => {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  };
  const poll = async (requestId: string) => {
    if (disposed || inputId !== requestId) return;
    try {
      const next = await unwrap(bridge.getRecipeInputProgress({ requestId }));
      if (!disposed && inputId === requestId && next) setProgress(next);
    } catch {
      if (!disposed && inputId === requestId) setControlError(true);
    }
    if (!disposed && inputId === requestId) pollTimer = setTimeout(() => void poll(requestId), 300);
  };
  const [choice, setChoice] = createSignal<ExchangeChoice | null>(null);
  const [preview, setPreview] = createSignal<ExchangePreview | null>(null);
  const [names, setNames] = createSignal<Record<number, string>>({});
  const [selected, setSelected] = createSignal<Set<string>>(new Set());
  const [selectedFlavors, setSelectedFlavors] = createSignal<Set<string>>(new Set());
  const [pending, setPending] = createSignal<ExchangeCommand | null>(null);
  const [result, setResult] = createSignal<ExchangeResult | null>(null);
  const [exported, setExported] = createSignal<{
    exported: number;
    skipped: number;
    unresolved: number;
  } | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const refresh = async () => {
    if (disposed) return;
    setRefreshFailed(false);
    try {
      await onCommitted();
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const locked = () => operation.busy() || pending() !== null;
  onCleanup(() => {
    disposed = true;
    decoder?.abort();
    stopPolling();
    if (inputId) void bridge.cancelRecipeInput({ requestId: inputId }).catch(() => {});
    const token = preview()?.token ?? choice()?.token;
    if (token && !pending()) discard(token);
  });
  const acceptPreview = (next: ExchangePreview | null) => {
    if (!next) return;
    if (disposed) {
      discard(next.token);
      return;
    }
    setChoice(null);
    setPreview(next);
    setNames(Object.fromEntries(next.recipes.map((row) => [row.index, row.name])));
    setSelected(new Set(next.recipes.map((row) => String(row.index))));
    setSelectedFlavors(new Set(next.recipeFlavors?.map((row) => row.id)));
    setResult(null);
    setExported(null);
  };
  const prepareRequest = async (request: RecipeInput) => {
    inputId = request.requestId;
    setControlError(false);
    setProgress({
      requestId: inputId,
      source: request.source,
      phase: "running",
      total: request.source === "atf-url" ? request.urls.length : 1,
      completed: 0,
      failed: 0
    });
    try {
      const pendingPreview = unwrap(bridge.prepareRecipeInput(request));
      pollTimer = setTimeout(() => void poll(request.requestId), 150);
      acceptPreview(await pendingPreview);
    } finally {
      inputId = null;
      stopPolling();
      if (!disposed) setProgress(null);
    }
  };
  const prepare = async (request: RecipeInput) => {
    if (!locked()) await operation.runAction(() => prepareRequest(request));
  };
  const acceptSelection = (next: ExchangeSelection | null) => {
    if (!next) return;
    if (!("candidates" in next)) {
      acceptPreview(next);
      return;
    }
    if (disposed) {
      discard(next.token);
      return;
    }
    setPreview(null);
    setChoice(next);
    setNames({});
    setSelected(new Set<string>());
    setResult(null);
    setExported(null);
  };
  const pick = async (kind: ExchangeKind | "auto" = "auto") => {
    if (locked()) return;
    await operation.runAction(async () => {
      acceptSelection(await unwrap(bridge.pickExchangeFile({ kind })));
    });
  };
  const reload = () =>
    operation.runAction(async () => {
      const value = preview();
      if (value && !pending()) {
        const next = await unwrap(bridge.getExchangePreview({ token: value.token }));
        if (!disposed) {
          setPreview(next);
          setSelected(
            (previous) =>
              new Set(next.recipes.map((row) => String(row.index)).filter((id) => previous.has(id)))
          );
          setSelectedFlavors(
            (previous) =>
              new Set(next.recipeFlavors?.filter((row) => previous.has(row.id)).map((row) => row.id))
          );
        }
      }
    });
  const execute = async (command: ExchangeCommand) => {
    setPending(command);
    try {
      const saved = await unwrap(bridge.commitExchange(command));
      if (disposed) return;
      setResult(saved);
      setPending(null);
      setPreview(null);
      setSelected(new Set<string>());
    } catch (error) {
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) setPending(null);
      throw error;
    }
    await refresh();
  };
  const conflicts = createMemo(() => {
    const view = preview();
    if (!view || !isRecipeExchangeKind(view.kind)) return new Set<number>();
    const existing = new Set(view.existingNames.map(recipeNameKey));
    const result = new Set<number>();
    const seen = new Map<string, number>();
    for (const row of view.recipes) {
      if (!selected().has(String(row.index))) continue;
      const key = recipeNameKey(names()[row.index] ?? row.name);
      if (!key || existing.has(key) || seen.has(key)) {
        result.add(row.index);
        if (seen.has(key)) result.add(seen.get(key)!);
      }
      seen.set(key, row.index);
    }
    return result;
  });
  return {
    choice,
    resolve: async (kind: ExchangeKind) => {
      const value = choice();
      if (locked() || !value || !value.candidates.includes(kind)) return;
      await operation.runAction(async () =>
        acceptPreview(await unwrap(bridge.resolveExchangeFile({ token: value.token, kind })))
      );
    },
    preview,
    readClipboard: async () => {
      if (locked()) return null;
      let result: string | null = null;
      await operation.runAction(async () => {
        const value = await unwrap(bridge.readRecipeClipboard());
        if (!disposed) result = value;
      });
      return result;
    },
    prepare,
    pickQr: async () => {
      if (locked()) return;
      await operation.runAction(async () => {
        const controller = new AbortController();
        decoder = controller;
        let token: string | undefined;
        try {
          const image = await unwrap(bridge.pickRecipeQrImage());
          token = image?.token;
          if (!image || disposed || controller.signal.aborted) return;
          const requestId = crypto.randomUUID();
          setProgress({ requestId, source: "qr-image", phase: "running", total: 1, completed: 0, failed: 0 });
          const text = await decodeQr(image, controller.signal);
          if (text && !disposed && !controller.signal.aborted)
            await prepareRequest({ requestId, source: "qr-image", token: image.token, text });
        } finally {
          if (token) discard(token);
          if (decoder === controller) decoder = null;
          if (!disposed) setProgress(null);
        }
      });
    },
    progress,
    controlError,
    cancelInput: async () => {
      decoder?.abort();
      if (!inputId) {
        setProgress(null);
        return;
      }
      const requestId = inputId;
      setControlError(false);
      try {
        await unwrap(bridge.cancelRecipeInput({ requestId }));
        if (!disposed && inputId === requestId)
          setProgress((value) => (value ? { ...value, phase: "cancelled" } : null));
      } catch {
        if (!disposed && inputId === requestId) setControlError(true);
      }
    },
    names,
    selected,
    result,
    exported,
    pending,
    refreshFailed,
    refresh,
    locked,
    busy: operation.busy,
    error: operation.error,
    pick,
    reload,
    conflicts,
    clearPreview: () => {
      if (locked()) return;
      const previous = preview() ?? choice();
      setPreview(null);
      setChoice(null);
      setResult(null);
      setExported(null);
      operation.clearError();
      if (previous) discard(previous.token);
    },
    updateName: (index: number, value: string) => {
      if (locked()) return;
      operation.clearError();
      setNames((previous) => ({ ...previous, [index]: value }));
    },
    selectedFlavors,
    selectFlavors: (value: Set<string>) => {
      if (!locked()) setSelectedFlavors(value);
    },
    select: (value: Set<string>) => {
      if (!locked()) {
        operation.clearError();
        setSelected(value);
      }
    },
    commit: async (
      excludeStock: boolean,
      missingMode: ExchangeCommand["missingMode"],
      actions?: Pick<NonNullable<ExchangeCommand["flavorSelection"]>, "addToStash" | "addToWishlist">
    ) => {
      const view = preview();
      if (locked() || !view || conflicts().size) return;
      const command: ExchangeCommand = {
        token: view.token,
        operationId: crypto.randomUUID(),
        revision: view.revision,
        excludeStock,
        missingMode,
        ...(actions
          ? {
              flavorSelection: {
                ...actions,
                ids: (view.recipeFlavors ?? [])
                  .filter(
                    (row) =>
                      selectedFlavors().has(row.id) &&
                      row.recipes.some((index) => selected().has(String(index)))
                  )
                  .map((row) => row.id)
              }
            }
          : {}),
        recipes: view.recipes
          .filter((row) => selected().has(String(row.index)))
          .map((row) => ({ index: row.index, name: (names()[row.index] ?? row.name).trim() }))
      };
      await operation.runAction(() => execute(command));
    },
    retry: () => (pending() ? operation.runAction(() => execute(pending()!)) : reload()),
    exportFile: async (command: ExchangeExport) => {
      if (locked()) return;
      await operation.runAction(async () => {
        const value = await unwrap(bridge.exportExchangeFile(command));
        if (value) setExported(value);
      });
    }
  };
}
