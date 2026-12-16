import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { QrExportPreview, QrExportRequest } from "../../../shared/application/recipe-qr-contract";
import { createOperation, unwrap } from "../operation";
export function createQrExportStore(bridge: ProfileBridge) {
  const operation = createOperation();
  const [preview, setPreview] = createSignal<QrExportPreview | null>(null);
  const [finishing, setFinishing] = createSignal(false);
  const [completed, setCompleted] = createSignal<"save" | "copy" | null>(null);
  let disposed = false;
  let generation = 0;
  const discard = (token: string) => {
    void bridge.discardExchange({ token }).catch(() => {});
  };
  const clear = () => {
    generation++;
    const token = preview()?.token;
    setPreview(null);
    setCompleted(null);
    operation.clearError();
    if (token) discard(token);
  };
  onCleanup(() => {
    disposed = true;
    const token = preview()?.token;
    if (token) discard(token);
  });
  return {
    preview,
    completed,
    finishing,
    busy: operation.busy,
    error: operation.error,
    clear,
    load: (request: QrExportRequest) =>
      operation.runAction(async () => {
        clear();
        const expected = generation;
        try {
          const result = await unwrap(bridge.getRecipeQrPreview(request));
          if (disposed || generation !== expected) discard(result.token);
          else setPreview(result);
        } catch (error) {
          if (generation === expected) throw error;
        }
      }),
    finish: (action: "save" | "copy") =>
      operation.runAction(async () => {
        const value = preview();
        if (!value) return;
        setCompleted(null);
        setFinishing(true);
        try {
          const finished = await unwrap(bridge.finishRecipeQr({ token: value.token, action }));
          if (finished && !disposed && preview() === value) setCompleted(action);
        } finally {
          if (!disposed) setFinishing(false);
        }
      })
  };
}
