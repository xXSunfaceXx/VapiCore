import { mergePreferenceChanges } from "../../shared/application/preference-patch";
import { createSignal, onCleanup, untrack } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../shared/application/profile-bridge";
import { defaultWorkspacePreferences } from "../../shared/application/workspace-defaults";
import type { WorkspacePreferences } from "../../shared/application/workspace-contract";
import { ApplicationError, unwrap } from "./operation";
import { DEFAULT_UI_THEME, type UiThemePreference } from "../../shared/ui-theme";

const tableSettings = [
  "ingredientLayout",
  "tableLayouts",
  "catalogLayout",
  "shoppingLayout",
  "storageLayout",
  "baseMixLayout",
  "density",
  "ingredientPageSize",
  "libraryPageSizes",
  "catalogPageSize",
  "shoppingPageSize",
  "storagePageSize"
] as const satisfies readonly (keyof WorkspacePreferences)[];

export function createPreferences(
  bridge: Pick<ProfileBridge, "getPreferences" | "savePreferences"> &
    Partial<Pick<ProfileBridge, "patchPreferences">>,
  initialTheme: UiThemePreference = DEFAULT_UI_THEME
) {
  const initial = { ...defaultWorkspacePreferences(), theme: initialTheme };
  const [value, setValue] = createSignal(initial);
  const [loaded, setLoaded] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  let version = 0;
  let savedVersion = 0;
  let confirmed = initial;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const persist = (): Promise<void> => {
    clearTimeout(timer);
    if (running) return running;
    if (disposed) return Promise.resolve();
    setError(null);
    running = (async () => {
      try {
        while (!disposed && savedVersion !== version) {
          const currentVersion = version;
          const snapshot = value();
          const saved = await unwrap(
            bridge.patchPreferences
              ? bridge.patchPreferences({ before: confirmed, after: snapshot })
              : bridge.savePreferences(snapshot)
          );
          if (disposed) return;
          setValue(mergePreferenceChanges(snapshot, value(), saved) as WorkspacePreferences);
          confirmed = saved;
          savedVersion = currentVersion;
        }
        if (!disposed) setPending(false);
      } catch (caught) {
        if (!disposed)
          setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
      }
    })().finally(() => {
      running = null;
    });
    return running;
  };
  onCleanup(() => {
    disposed = true;
    clearTimeout(timer);
  });
  return {
    value,
    loaded,
    pending,
    error,
    load: async () => {
      if (disposed) return;
      const previous = confirmed;
      const next = await unwrap(bridge.getPreferences());
      if (disposed) return;
      setValue(pending() ? (mergePreferenceChanges(previous, value(), next) as WorkspacePreferences) : next);
      confirmed = next;
      setLoaded(true);
    },
    update: (next: WorkspacePreferences) => {
      if (disposed || !loaded()) return;
      const previous = untrack(value);
      setValue(next);
      version += 1;
      setPending(true);
      clearTimeout(timer);
      // A completed resize is a single edit. Submit it even if the user closes immediately.
      if (tableSettings.some((key) => previous[key] !== next[key])) void untrack(persist);
      else timer = setTimeout(() => void persist(), 150);
    },
    retry: () => persist(),
    flush: () => persist(),
    discard: async () => {
      if (disposed || running) return;
      clearTimeout(timer);
      savedVersion = version;
      setValue(confirmed);
      setPending(false);
      setError(null);
    }
  };
}
