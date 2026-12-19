type ActivitySource =
  | "runtimeSettings"
  | "resets"
  | "diagnostics"
  | "files"
  | "filesDirty"
  | "location"
  | "backups"
  | "translations"
  | "features"
  | "linkOperation"
  | "network"
  | "networkUpdating"
  | "listActions"
  | "shopping"
  | "critical"
  | "settingsCritical"
  | "settingsDirty"
  | "operation"
  | "ingredients"
  | "calculator"
  | "mixRetry"
  | "calculatorPersistence"
  | "baseMix"
  | "mixDraft"
  | "storage"
  | "storageDirty"
  | "drawerOpen"
  | "preferencesPending"
  | "maintenance";

export type WorkspaceActivitySources = Readonly<Record<ActivitySource, () => boolean>>;

/** Lazy accessors retain Solid tracking and the deliberate differences between operation gates. */
export function createWorkspaceActivity(read: WorkspaceActivitySources) {
  const busyExceptStorage = () =>
    read.runtimeSettings() ||
    read.resets() ||
    read.diagnostics() ||
    read.files() ||
    read.location() ||
    read.backups() ||
    read.translations() ||
    read.features() ||
    read.linkOperation() ||
    read.network() ||
    read.listActions() ||
    read.shopping() ||
    read.critical() ||
    read.settingsCritical() ||
    read.operation() ||
    read.ingredients() ||
    read.calculator() ||
    read.baseMix();
  const busy = () => busyExceptStorage() || read.storage();
  // Temporary inputs do not write to the profile. A submitted mix with no
  // confirmed result still owns its original operation and source revisions.
  const settingsWriteBlocked = () =>
    read.maintenance() ||
    read.baseMix() ||
    read.drawerOpen() ||
    read.settingsCritical() ||
    read.storage() ||
    read.storageDirty() ||
    read.settingsDirty() ||
    read.critical() ||
    read.operation() ||
    read.linkOperation() ||
    read.network() ||
    read.listActions() ||
    read.ingredients() ||
    read.shopping() ||
    read.calculator() ||
    read.mixRetry();
  const profileWriteBlocked = () =>
    settingsWriteBlocked() ||
    read.features() ||
    read.translations() ||
    read.preferencesPending() ||
    read.calculatorPersistence();
  const otherSettingsActive = () => read.backups() || read.location() || read.files() || read.diagnostics();
  const gates = {
    page: read.maintenance,
    storage: () => read.maintenance() || busyExceptStorage() || read.mixRetry(),
    listAction: () =>
      read.maintenance() ||
      read.features() ||
      read.storage() ||
      read.storageDirty() ||
      read.settingsDirty() ||
      read.critical() ||
      read.operation() ||
      read.ingredients() ||
      read.shopping() ||
      read.calculator() ||
      read.mixRetry(),
    features: () => settingsWriteBlocked() || read.runtimeSettings() || read.resets(),
    runtimeSettings: () =>
      settingsWriteBlocked() ||
      otherSettingsActive() ||
      read.resets() ||
      read.features() ||
      read.translations() ||
      read.preferencesPending(),
    backups: () => read.files() || read.location() || profileWriteBlocked(),
    location: () =>
      read.files() || read.filesDirty() || read.mixDraft() || read.backups() || profileWriteBlocked(),
    databaseFile: () => read.location() || read.backups() || profileWriteBlocked(),
    navigation: () =>
      read.runtimeSettings() ||
      read.resets() ||
      read.diagnostics() ||
      read.files() ||
      read.location() ||
      read.backups() ||
      read.translations() ||
      read.features() ||
      read.settingsCritical() ||
      read.storage() ||
      read.baseMix() ||
      read.critical() ||
      (read.drawerOpen() && busy()),
    reset: () =>
      profileWriteBlocked() ||
      otherSettingsActive() ||
      read.runtimeSettings() ||
      read.networkUpdating() ||
      read.filesDirty(),
    diagnostics: () =>
      read.settingsCritical() || read.settingsDirty() || read.location() || read.backups() || read.files()
  };
  return { busy, blockedFor: (operation: keyof typeof gates) => gates[operation]() };
}
