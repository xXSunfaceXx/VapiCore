import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import {
  atfUsageFaultSchema,
  type AtfUsageFault,
  type AtfUsageResult
} from "../../../shared/application/atf-usage-contract";
import { ApplicationError, unwrap } from "../operation";

export function createAtfUsageStore(bridge: Pick<ProfileBridge, "loadAtfUsage" | "cancelAtfUsage">) {
  const [data, setData] = createSignal<AtfUsageResult | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<AtfUsageFault | null>(null);
  let current: string | null = null;
  let disposed = false;
  const cancel = () => {
    const requestId = current;
    current = null;
    if (requestId) void bridge.cancelAtfUsage({ requestId }).catch(() => undefined);
  };
  onCleanup(() => {
    disposed = true;
    cancel();
  });
  return {
    data,
    loading,
    error,
    load: async (ingredientId: string, refresh = false) => {
      if (disposed) return null;
      cancel();
      const requestId = crypto.randomUUID();
      current = requestId;
      if (!refresh || data()?.ingredientId !== ingredientId) setData(null);
      setError(null);
      setLoading(true);
      try {
        const result = await unwrap(
          bridge.loadAtfUsage({ ingredientId, requestId, ...(refresh ? { refresh: true } : {}) })
        );
        if (disposed || current !== requestId) return null;
        if (result.ingredientId !== ingredientId) throw new Error("Unexpected ATF target");
        setData(result);
        return result;
      } catch (caught) {
        if (!disposed && current === requestId) {
          const fault = atfUsageFaultSchema.safeParse(
            caught instanceof ApplicationError ? caught.code : null
          );
          setError(fault.success ? fault.data : "ATF_USAGE_FAILED");
        }
        return null;
      } finally {
        if (current === requestId) {
          current = null;
          setLoading(false);
        }
      }
    }
  };
}
