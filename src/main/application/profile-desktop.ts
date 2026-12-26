import type {
  DesktopConfiguration,
  DesktopPort,
  RuntimeValues
} from "../../shared/application/runtime-settings-contract";
import type { TranslationScope } from "../../shared/application/translation-catalog";

export function createProfileDesktop(context: {
  desktop: DesktopPort | undefined;
  state: () => "inactive" | "ready" | "locked";
  settings: () => RuntimeValues;
  language: () => string;
  nativeText: (scope: TranslationScope, language: string, key: string) => string;
  encrypted: () => boolean;
}) {
  const { desktop, nativeText } = context;
  let lockedTray: DesktopConfiguration | null = null;

  // Only these tray preferences and labels may outlive the unlocked session.
  function tray(values: RuntimeValues, locked: boolean): DesktopConfiguration {
    const language = context.language();
    return {
      trayEnabled: values.trayEnabled,
      trayIconTone: values.trayIconTone,
      closeToTray: values.closeToTray,
      openLabel: nativeText("runtime", language, "open"),
      hideLabel: nativeText("runtime", language, "hide"),
      lockLabel: nativeText("workflow", language, "lock"),
      unlockLabel: nativeText("runtime", language, "unlockApp"),
      quitLabel: nativeText("runtime", language, "quit"),
      lockEnabled: !locked && context.encrypted(),
      locked
    };
  }

  function snapshotForLock() {
    if (!desktop) return null;
    try {
      const values = context.settings();
      return values.trayEnabled ? tray(values, true) : null;
    } catch {
      // A broken tray preference must never prevent locking.
      return null;
    }
  }

  function syncDesktop() {
    if (!desktop) return { available: false };
    try {
      const state = context.state();
      if (state === "locked") return desktop.sync(lockedTray);
      lockedTray = null;
      if (state === "inactive") return desktop.sync(null);
      const values = context.settings();
      return desktop.sync({
        ...tray(values, false),
        autoLockEnabled: values.autoLockEnabled,
        autoLockMinutes: values.autoLockMinutes
      });
    } catch {
      try {
        desktop.sync(null);
      } catch {
        // A failing native tray cannot invalidate a committed settings change.
      }
      return { available: false };
    }
  }

  return {
    syncDesktop,
    snapshotForLock,
    didLock(snapshot: DesktopConfiguration | null) {
      lockedTray = snapshot;
    }
  };
}
