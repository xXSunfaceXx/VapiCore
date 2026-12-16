import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import type { PackageContext, PackageOwner } from "../../../shared/application/packages-contract";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import { ApplicationError, unwrap } from "../operation";

export function createPackageOverviewStore(
  bridge: Pick<ProfileBridge, "getPackageContext">,
  owner: () => PackageOwner | null
) {
  const [context, setContext] = createSignal<PackageContext | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  let generation = 0;
  let disposed = false;
  const ownerKey = createMemo(() => {
    const selected = owner();
    return selected ? JSON.stringify([selected.group, selected.id]) : null;
  });
  const load = async () => {
    if (disposed) return;
    const selected = owner();
    const key = ownerKey();
    const version = ++generation;
    setContext(null);
    setError(null);
    setLoading(Boolean(selected));
    if (!selected) return;
    const current = () => !disposed && version === generation && ownerKey() === key;
    try {
      const next = await unwrap(bridge.getPackageContext({ ...selected }));
      if (!current()) return;
      if (next.owner.group !== selected.group || next.owner.id !== selected.id)
        throw new ApplicationError("IPC_PROTOCOL_ERROR");
      setContext(next.enabled ? next : null);
    } catch (caught) {
      if (current()) setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
    } finally {
      if (current()) setLoading(false);
    }
  };
  createEffect(on(ownerKey, () => void load()));
  onCleanup(() => {
    disposed = true;
    generation++;
  });
  return { context, loading, error, retry: () => (loading() ? Promise.resolve() : load()) };
}
