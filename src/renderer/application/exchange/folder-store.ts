import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  RecipeFolderOptions,
  RecipeFolderState,
  RecipeFolderStep
} from "../../../shared/application/recipe-folder-contract";
import { ApplicationError, createOperation, isUncertainErrorCode, unwrap } from "../operation";

export function createRecipeFolderStore(bridge: ProfileBridge, onCommitted: () => Promise<void>) {
  const operation = createOperation();
  const cancellation = createOperation();
  const [state, setState] = createSignal<RecipeFolderState | null>(null);
  const [pending, setPending] = createSignal<RecipeFolderStep | null>(null);
  const defaultOptions: RecipeFolderOptions = { addToStash: true, addToWishlist: false };
  const [options, setOptions] = createSignal<RecipeFolderOptions>(defaultOptions);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  let disposed = false;
  let cancelling = false;
  const locked = () => operation.busy() || cancellation.busy() || Boolean(pending());
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await onCommitted();
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const cancel = async () => {
    const view = state();
    if (!view || view.phase === "complete") return;
    cancelling = true;
    await cancellation.runAction(async () => {
      const next = await unwrap(bridge.cancelRecipeImportFolder({ token: view.token }));
      if (!disposed && state()?.token === view.token) setState(next);
    });
  };
  onCleanup(() => {
    disposed = true;
    const view = state();
    if (view && view.phase !== "complete")
      void bridge.cancelRecipeImportFolder({ token: view.token }).catch(() => {});
  });
  const start = async () => {
    if (operation.busy() || disposed || (!pending() && !["ready", "running"].includes(state()?.phase ?? "")))
      return;
    await operation.runAction(async () => {
      try {
        while (!disposed) {
          const view = state();
          if (
            !view ||
            (!pending() && (cancelling || view.phase === "complete" || view.phase === "cancelled"))
          )
            break;
          const command = pending() ?? {
            token: view.token,
            operationId: crypto.randomUUID(),
            step: view.step,
            options: { ...options() }
          };
          setPending(command);
          try {
            const next = await unwrap(bridge.stepRecipeImportFolder(command));
            if (disposed) return;
            setPending(null);
            setState(cancelling && next.phase !== "complete" ? { ...next, phase: "cancelled" } : next);
          } catch (error) {
            if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code))
              setPending(null);
            throw error;
          }
          // Give rendering and cancellation a turn between committed chunks.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      } finally {
        if (!disposed && state()?.imported) await refresh();
      }
    });
  };
  return {
    state,
    pending,
    options,
    locked,
    busy: operation.busy,
    error: () => operation.error() ?? cancellation.error(),
    refreshFailed,
    ready: () => !locked() && ["ready", "running"].includes(state()?.phase ?? ""),
    dirty: () => Boolean(pending() || state()?.phase === "ready" || state()?.phase === "running"),
    start,
    retry: () => (pending() || !cancellation.error() ? start() : cancel()),
    cancel,
    refresh,
    setOptions: (value: RecipeFolderOptions) => {
      if (!locked() && state()?.step === 0) setOptions(value);
    },
    clear: () => {
      if (locked()) return;
      const view = state();
      if (view && view.phase !== "complete")
        void bridge.cancelRecipeImportFolder({ token: view.token }).catch(() => {});
      setState(null);
      operation.clearError();
      cancellation.clearError();
      cancelling = false;
    },
    pick: async () => {
      if (locked()) return;
      await operation.runAction(async () => {
        const next = await unwrap(bridge.pickRecipeImportFolder());
        if (!next) return;
        if (disposed) {
          void bridge.cancelRecipeImportFolder({ token: next.token }).catch(() => {});
          return;
        }
        cancelling = false;
        cancellation.clearError();
        setState(next);
        setOptions(defaultOptions);
        setPending(null);
        setRefreshFailed(false);
      });
    }
  };
}
export type RecipeFolderStore = ReturnType<typeof createRecipeFolderStore>;
