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
  | "calculatorRetry"
  | "calculatorPersistence"
  | "baseMix"
  | "baseMixDirty"
  | "storage"
  | "storageDirty"
  | "drawerOpen"
  | "preferencesPending"
  | "maintenance";

export type WorkspaceActivitySources = Readonly<Record<ActivitySource, () => boolean>>;

/** Lazy accessors retain Solid tracking and the deliberate differences between operation gates. */
export function createWorkspaceActivity(read: WorkspaceActivitySources) {
  const baseMixInUse = () => read.baseMix() || read.baseMixDirty();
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
  const profileTransitionBlocked = () =>
    baseMixInUse() ||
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
    read.features() ||
    read.translations() ||
    read.ingredients() ||
    read.shopping() ||
    read.calculator() ||
    read.preferencesPending() ||
    read.calculatorPersistence() ||
    read.calculatorRetry();
  const gates = {
    page: read.maintenance,
    storage: () => read.maintenance() || busyExceptStorage() || read.calculatorRetry(),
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
      read.calculatorRetry(),
    features: () =>
      baseMixInUse() ||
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
      read.calculatorRetry(),
    backups: () => read.filesDirty() || read.files() || read.location() || profileTransitionBlocked(),
    location: () => read.files() || read.filesDirty() || read.backups() || profileTransitionBlocked(),
    databaseFile: () => read.location() || read.backups() || profileTransitionBlocked(),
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
      baseMixInUse() ||
      read.drawerOpen() ||
      read.critical() ||
      read.settingsCritical() ||
      read.storage() ||
      read.storageDirty() ||
      read.settingsDirty() ||
      read.operation() ||
      read.ingredients() ||
      read.calculator() ||
      read.shopping() ||
      read.network() ||
      read.networkUpdating() ||
      read.features() ||
      read.translations() ||
      read.backups() ||
      read.location() ||
      read.files() ||
      read.filesDirty() ||
      read.diagnostics() ||
      read.listActions() ||
      read.linkOperation() ||
      read.preferencesPending() ||
      read.calculatorPersistence() ||
      read.calculatorRetry(),
    diagnostics: () =>
      read.settingsCritical() || read.settingsDirty() || read.location() || read.backups() || read.files()
  };
  return { busy, blockedFor: (operation: keyof typeof gates) => gates[operation]() };
}
