import { createSignal } from "solid-js";
import { stableRows } from "../../utils/stable-rows";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ShoppingSummary } from "../../../shared/application/list-actions-contract";
import { createOperation, unwrap } from "../operation";
export function createShoppingStore(bridge: ProfileBridge) {
  const [rows, setRows] = createSignal<ShoppingSummary[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  const operation = createOperation();
  return {
    rows,
    loaded,
    busy: operation.busy,
    error: operation.error,
    load: () =>
      operation.runAction(async () => {
        const next = await unwrap(bridge.listShopping());
        setRows((previous) => stableRows(previous, next, (row) => row.id));
        setLoaded(true);
      })
  };
}
export type ShoppingStore = ReturnType<typeof createShoppingStore>;
