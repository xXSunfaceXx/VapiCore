import { batch, createSignal, onCleanup } from "solid-js";
import { stableRows } from "../../utils/stable-rows";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { IngredientContext } from "../../../shared/application/workspace-contract";
import type { IngredientRow } from "../../../shared/types";
import { ApplicationError, createOperation, unwrap } from "../operation";

export function createIngredientStore(bridge: ProfileBridge) {
  const [rows, setRows] = createSignal<IngredientRow[]>([]);
  const [context, setContext] = createSignal<IngredientContext | null>(null);
  const operation = createOperation();
  let disposed = false;
  let contextGeneration = 0;
  let contextRead: Promise<void> | undefined;
  onCleanup(() => {
    disposed = true;
    contextGeneration++;
    contextRead = undefined;
  });
  const refreshContext = () => {
    if (disposed) return Promise.resolve();
    if (operation.busy()) return Promise.reject(new ApplicationError("DB_BUSY"));
    if (contextRead) return contextRead;
    const generation = ++contextGeneration;
    const active = () => !disposed && generation === contextGeneration;
    // The caller owns its save/retry state. A context read must not disable
    // the field whose autosave requested it or report a failed write.
    const request = unwrap(bridge.getIngredientContext())
      .then(
        (next) => {
          if (active()) setContext(next);
        },
        (error: unknown) => {
          if (active()) throw error;
        }
      )
      .finally(() => {
        if (contextRead === request) contextRead = undefined;
      });
    contextRead = request;
    return contextRead;
  };
  return {
    rows,
    context,
    busy: operation.busy,
    error: operation.error,
    refreshContext,
    rate: (ids: readonly string[], rating: number) =>
      operation.runAction(async () => {
        const targets = rows()
          .filter((row) => ids.includes(row.id))
          .map((row) => ({ ...row, rating }));
        const changed = await unwrap(bridge.saveIngredients(targets));
        const updated = new Map(changed.map((row) => [row.id, row]));
        setRows((previous) => previous.map((row) => updated.get(row.id) ?? row));
      }),
    load: () =>
      operation.runAction(async () => {
        const generation = ++contextGeneration;
        contextRead = undefined;
        const [nextRows, nextContext] = await Promise.all([
          unwrap(bridge.listIngredients()),
          unwrap(bridge.getIngredientContext())
        ]);
        if (disposed || generation !== contextGeneration) return;
        batch(() => {
          setRows((previous) => stableRows(previous, nextRows, (row) => row.id));
          setContext(nextContext);
        });
      }),
    save: async (draft: IngredientRow) => {
      const updated = await unwrap(bridge.saveIngredients([draft]));
      const saved = updated.find((row) => row.id === draft.id);
      if (!saved) throw new Error("Missing saved ingredient");
      setRows((previous) =>
        previous.some((row) => row.id === saved.id)
          ? previous.map((row) => (row.id === saved.id ? saved : row))
          : [...previous, saved]
      );
      return saved;
    }
  };
}
export type IngredientStore = ReturnType<typeof createIngredientStore>;
