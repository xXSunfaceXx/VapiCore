import { createEffect, createSignal, on, onCleanup, untrack } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import { updateRunning } from "../../../shared/application/update-running";
import type { UpdateState } from "../../../shared/application/update-state-contract";
import type { UpdateSettings } from "../../../shared/application/update-settings-contract";
import { ApplicationError, unwrap } from "../operation";

export type UpdateBridge = Pick<
  ProfileBridge,
  | "getApplicationInfo"
  | "getUpdateState"
  | "getUpdateSettings"
  | "changeUpdateSettings"
  | "startUpdateCheck"
  | "checkUpdatesAutomatically"
  | "startUpdateDownload"
  | "cancelUpdate"
>;
export { updateRunning };
export const updateCancellable = (state: UpdateState | null) =>
  updateRunning(state) && state?.phase !== "openingBrowser";

export function createUpdateStore(
  bridge: UpdateBridge,
  enabled: () => boolean,
  paused: () => boolean = () => false
) {
  const [data, setData] = createSignal<UpdateState | null>(null);
  const [settings, setSettings] = createSignal<UpdateSettings | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [saved, setSaved] = createSignal(false);
  let generation = 0;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const fail = (caught: unknown) =>
    setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
  const poll = () => {
    clear();
    if (disposed || paused() || busy() || error() || document.visibilityState === "hidden") return;
    if (updateRunning(data())) timer = setTimeout(() => void load(true), 500);
    else if (
      data()?.phase === "available" ||
      (settings()?.configured && settings()?.automaticChecks && enabled())
    )
      timer = setTimeout(() => void load(true), 30_000);
  };
  const load = async (background = false) => {
    if (disposed || paused() || busy() || loading()) return;
    clear();
    const current = ++generation;
    setLoading(true);
    setError(null);
    try {
      const [next, preferences] = await Promise.all([
        unwrap(bridge.getUpdateState()),
        unwrap(bridge.getUpdateSettings())
      ]);
      if (disposed || current !== generation) return;
      setData(next);
      setSettings(preferences);
      if (
        background &&
        enabled() &&
        preferences.configured &&
        preferences.automaticChecks &&
        !updateRunning(next) &&
        next.phase !== "downloaded" &&
        document.visibilityState !== "hidden"
      ) {
        const automatic = await unwrap(bridge.checkUpdatesAutomatically());
        if (!disposed && current === generation) setData(automatic);
      }
    } catch (caught) {
      if (!disposed && current === generation) fail(caught);
    } finally {
      if (!disposed && current === generation) {
        setLoading(false);
        poll();
      }
    }
  };
  const command = async (action: () => Promise<UpdateState>) => {
    if (disposed || paused() || busy()) return;
    clear();
    const current = ++generation;
    setLoading(false);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const next = await action();
      if (!disposed && current === generation) setData(next);
    } catch (caught) {
      if (!disposed && current === generation) fail(caught);
    } finally {
      if (!disposed) {
        setBusy(false);
        poll();
      }
    }
  };
  const visibility = () => {
    clear();
    if (!disposed && document.visibilityState !== "hidden" && data() && !error()) void load(true);
  };
  document.addEventListener("visibilitychange", visibility);
  createEffect(
    on(
      paused,
      (value) => {
        if (value) {
          clear();
          generation++;
          setLoading(false);
        } else if (data()) void load();
      },
      { defer: true }
    )
  );
  createEffect(
    on(
      enabled,
      () => {
        if (data()) untrack(() => void load());
      },
      { defer: true }
    )
  );
  onCleanup(() => {
    disposed = true;
    generation++;
    clear();
    document.removeEventListener("visibilitychange", visibility);
  });
  const setOptions = (patch: Partial<Pick<UpdateSettings, "automaticChecks" | "interval" | "source">>) => {
    const previous = settings();
    if (!previous || error()) return;
    return command(async () => {
      const next = await unwrap(
        bridge.changeUpdateSettings({
          automaticChecks: previous.automaticChecks,
          ...patch,
          expectedRevision: previous.revision
        })
      );
      if (!disposed) {
        setSettings(next);
        setSaved(true);
      }
      return unwrap(bridge.getUpdateState());
    });
  };
  return {
    data,
    settings,
    busy,
    loading,
    error,
    saved,
    enabled,
    load,
    installedVersion: async () => {
      try {
        return (await unwrap(bridge.getApplicationInfo())).version;
      } catch {
        return null;
      }
    },
    setOptions,
    setAutomatic: (automaticChecks: boolean) => setOptions({ automaticChecks }),
    check: () => {
      if (
        error() ||
        !enabled() ||
        !settings()?.configured ||
        updateRunning(data()) ||
        data()?.phase === "downloaded"
      )
        return;
      return command(() => unwrap(bridge.startUpdateCheck()));
    },
    download: (offerId: string) => {
      if (error() || !enabled() || data()?.phase !== "available" || data()?.offerId !== offerId) return;
      return command(() => unwrap(bridge.startUpdateDownload({ offerId })));
    },
    cancel: () => {
      if (updateCancellable(data())) return command(() => unwrap(bridge.cancelUpdate()));
    }
  };
}
export type UpdateStore = ReturnType<typeof createUpdateStore>;
