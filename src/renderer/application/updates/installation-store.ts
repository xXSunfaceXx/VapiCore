import { createSignal, onCleanup } from "solid-js";
import type {
  DesktopUpdateBridge,
  InstallationState
} from "../../../shared/application/update-maintenance-contract";

export function createInstallationStore(bridge?: Partial<DesktopUpdateBridge>) {
  const [state, setState] = createSignal<InstallationState>({
    supported: false,
    phase: "idle",
    error: null,
    profileClosed: false
  });
  const [busy, setBusy] = createSignal(false);
  const [unknown, setUnknown] = createSignal(false);
  let disposed = false;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const load = async () => {
    if (disposed || !bridge?.getInstallState) return;
    clearTimeout(timer);
    const current = ++revision;
    try {
      const next = await bridge.getInstallState();
      if (!disposed && current === revision) {
        setState(next);
        setUnknown(false);
      }
    } catch {
      if (!disposed && current === revision) setUnknown(true);
    }
    if (!disposed && busy()) timer = setTimeout(() => void load(), 500);
  };
  const run = async (action: () => Promise<InstallationState>) => {
    if (disposed || busy() || unknown() || state().profileClosed) return;
    revision++;
    setBusy(true);
    setState({ ...state(), phase: "preparing", error: null });
    timer = setTimeout(() => void load(), 500);
    try {
      const next = await action();
      revision++;
      if (!disposed) {
        setState(next);
        setUnknown(false);
      }
    } catch {
      if (!disposed) {
        revision++;
        setUnknown(true);
        await load();
      }
    } finally {
      if (!disposed) {
        clearTimeout(timer);
        setBusy(false);
      }
    }
  };
  onCleanup(() => {
    disposed = true;
    revision++;
    clearTimeout(timer);
  });
  return {
    state,
    busy,
    unknown,
    load,
    install: (offerId: string) => {
      if (bridge?.installUpdate && state().supported) return run(() => bridge.installUpdate!(offerId));
    },
    recover: () => {
      if (bridge?.recoverUpdate && state().supported) return run(() => bridge.recoverUpdate!());
    }
  };
}
export type InstallationStore = ReturnType<typeof createInstallationStore>;
