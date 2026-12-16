import { SaveButton } from "../components/SaveButton";
import { ActionFeedback } from "../components/PointerFeedback";
import { createAromaMapStore } from "./aroma-map/store";
import { createManualReadingState } from "./manual/reading-state";
import { aromaMapText } from "./aroma-map/text";
import { APP_BUNDLED_LANGUAGE_OPTIONS, languageName } from "../../shared/language";
import { DEFAULT_MASS_ROUNDING, DEFAULT_MASS_UNIT } from "../../shared/constants";
import type { WorkspacePage } from "../../shared/application/workspace-window-contract";
import { createTheme } from "../theme";
import type { UiThemePreference } from "../../shared/ui-theme";
import { createDiagnosticsStore } from "./diagnostics/store";
import { observeResize } from "../components/observeResize";
import { DiagnosticsStatus } from "./diagnostics/DiagnosticsStatus";
import { diagnosticsText } from "./diagnostics/text";
import { createDatabaseFileStore } from "./database-file/store";
import { DatabaseFileStatus } from "./database-file/DatabaseFileSettings";
import { createLocationStore } from "./location/store";
import { LocationStatus } from "./location/LocationStatus";
import { createBackupStore } from "./backups/store";
import { BackupStatus } from "./backups/BackupStatus";
import { backupText } from "./backups/text";
import { createTranslationStore } from "./translations/store";
import { TranslationStatus } from "./translations/TranslationStatus";
import { translationText } from "./translations/text";
import { createStatisticsStore } from "./statistics/store";
import { statisticsText } from "./statistics/text";
import { statisticsPreferences } from "../../shared/application/statistics-contract";
import { FeatureStatus } from "./features/FeatureStatus";
import { createFeatureStore } from "./features/store";
import { featureText } from "./features/text";
import { createBaseMixStore } from "./base-mix/store";
import { newBaseDraft } from "./base-mix/model";
import {
  DeferredManufacturerPanel,
  DeferredCategoryPanel,
  DeferredDiagnosticsSettings,
  DeferredFeatureSettings,
  DeferredNetworkSettings,
  DeferredTranslationSettings,
  DeferredLibraryPage,
  DeferredShoppingPage,
  DeferredIngredientsPage,
  DeferredStoragePanel,
  DeferredImportTemplatesSettings,
  DeferredColorsSettings,
  DeferredDefaultsSettings,
  DeferredDatabaseSettings,
  DeferredInfoSettings,
  DeferredLiquidDetailsPanel,
  DeferredPremixMixPanel,
  DeferredIntakePanel,
  DeferredMetadataPanel,
  DeferredShoppingDetailsPanel,
  DeferredShoppingMissingPanel,
  DeferredProductionPanel,
  DeferredPackagePanel,
  DeferredCatalogPanel,
  DeferredRecipeDetails,
  DeferredStatisticsFilters,
  DeferredStatisticsPage,
  DeferredManualPage,
  DeferredAromaMapPage,
  DeferredAromaMapDetails,
  DeferredAromaMapExclusions,
  DeferredAromaMapCombination,
  DeferredAromaMapCategories,
  DeferredBaseMixPanel,
  DeferredIngredientEditor,
  DeferredExchangePanel,
  DeferredAtfUsagePanel
} from "./deferred-views";
import type { ViewLoadState } from "../components/DeferredView";
import { ViewLoadStatus } from "./ViewLoadStatus";
import type { CopyEntryQr } from "./exchange/ExchangeActions";
import { exchangeText, exchangeActionError, recipeQrText } from "./exchange/common-text";
import { CategoryImages } from "../components/CategoryImages";
import { colorText } from "./colors/text";
import { functionColorVariables } from "./colors/presentation";
import { functionColors } from "../../shared/application/function-colors-contract";
import { createListSession } from "./lists/state";
import { createNetworkStore } from "./network/store";
import { atfUsageText } from "./atf-usage/text";
import { NetworkStatus } from "./network/NetworkStatus";
import { networkText } from "./network/text";
import { createUpdateStore } from "./updates/store";
import { createRendererMaintenance } from "./updates/maintenance";
import { createWorkspaceRefresh } from "./workspace-refresh";
import { createWorkspaceActivity } from "./workspace-activity";
import { createWorkspaceDataRefresh } from "./workspace-data-refresh";
import { createInstallationStore } from "./updates/installation-store";
import { InstallationStatus, InstallationActions } from "./updates/InstallationStatus";
import type { MaintenanceHandler } from "../../shared/application/update-maintenance-contract";
import { UpdateStatus, UpdateIndicator } from "./updates/UpdateStatus";
import { updateText } from "./updates/text";
import { createCatalogStore } from "./catalog/store";
import { createShoppingStore } from "./shopping/store";
import { createListActionStore } from "./list-actions/store";
import { ListActionStatus } from "./list-actions/ListActionStatus";
import { metadataTitles } from "./metadata/model";
import {
  untrack,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount
} from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import { Navigation } from "../components/Navigation";
import { SettingsLayout, SettingsPage } from "../components/SettingsPage";
import { Drawer } from "../components/Drawer";
import { Icon } from "../components/Icon";
import { createDrawerState } from "../drawer-state";
import { DRAWER_DEFAULT_WIDTH } from "../drawer-sizing";
import { messages, type LabelKey, type Language } from "../labels";
import { workflowText, errorText } from "./text";
import { SettingsLeavePrompt } from "../components/SettingsLeavePrompt";
import { createWorkspaceNavigation, type PageDestination } from "../workspace-navigation";
import { StatusBar, StatusMessage } from "../status/Status";
import { formatCalculation } from "../format-number";
import { createIngredientStore } from "./ingredients/store";
import { createPreferences } from "./preferences";
import { ApplicationError, createOperation, unwrap } from "./operation";

import type { WorkspacePanel as Panel } from "./workspace-panel";
import { createWorkspaceListActions } from "./workspace-list-actions";
import { createCalculatorStore } from "./calculator/store";
import { CalculatorPage } from "./calculator/CalculatorPage";
import { CalculatorNotesPanel } from "./calculator/CalculatorNotesPanel";
import { MassUnitSettings } from "./settings/MassUnitSettings";

type MixingPanel = Extract<Panel, { kind: "production" | "premix-mix" }>;

export function Workspace(props: {
  bridge: ProfileBridge;
  detachedPage?: WorkspacePage;
  status: Extract<ProfileStatus, { phase: "ready" }>;
  onStatus: (status: ProfileStatus) => void;
  onCritical: (value: boolean) => void;
  onDirty: (value: boolean) => void;
  onLanguage?: (value: Language | null) => void;
  initialTheme?: UiThemePreference;
  onTheme?: (value: UiThemePreference) => void;
  onMaintenance?: (handler: MaintenanceHandler | null) => void;
  onMaintenanceState?: (held: boolean, closing: boolean) => void;
}) {
  const listSession = createListSession();
  const manualReading = createManualReadingState();
  const preferences = createPreferences(
    untrack(() => props.bridge),
    untrack(() => props.initialTheme)
  );
  const scale = createScaleStore(
    untrack(() => props.bridge),
    preferences
  );
  const translations = createTranslationStore(
    untrack(() => props.bridge),
    () => preferences.value().language,
    (language) => preferences.update({ ...preferences.value(), language })
  );
  const operation = createOperation();
  const linkOperation = createOperation();
  const qrCopy = createOperation();
  const [qrCopied, setQrCopied] = createSignal(false);
  const [starting, setStarting] = createSignal(true);
  const [exchangeReady, setExchangeReady] = createSignal(false);
  const store = createIngredientStore(untrack(() => props.bridge));
  const calculator = createCalculatorStore(
    untrack(() => props.bridge),
    store.rows,
    store.load
  );
  const baseMix = createBaseMixStore(
    untrack(() => props.bridge),
    () => newBaseDraft("", "", calculator.defaults()),
    () => refreshMixLists(),
    calculator.defaults
  );
  const baseMixInUse = () => baseMix.busy() || baseMix.dirty();
  const shopping = createShoppingStore(untrack(() => props.bridge));
  const refreshShopping = () => refreshCoordinator.refreshAfter("shopping");
  const catalog = createCatalogStore(
    untrack(() => props.bridge),
    refreshShopping
  );
  const network = createNetworkStore(untrack(() => props.bridge));
  const installation = createInstallationStore(window.vapiDesktop);
  const [updatePaused, setUpdatePaused] = createSignal(false);
  const updates = createUpdateStore(
    untrack(() => props.bridge),
    () => !network.uncertain() && network.data()?.enabled === true,
    updatePaused
  );
  const drawer = createDrawerState<Panel>();
  const [collapsed, setCollapsed] = createSignal(window.innerWidth < 720);
  const [critical, setCritical] = createSignal(false);
  const [settingsCritical, setSettingsCritical] = createSignal(false);
  const [settingsDirty, setSettingsDirty] = createSignal(false);
  const [storageBusy, setStorageBusy] = createSignal(false);
  const [storageDirty, setStorageDirty] = createSignal(false);
  const [storageDiscardBlocked, setStorageDiscardBlocked] = createSignal(false);
  const [drawerDiscardBlocked, setDrawerDiscardBlocked] = createSignal(false);
  const [shoppingDetailsReady, setShoppingDetailsReady] = createSignal(false);
  const [shoppingMissingReady, setShoppingMissingReady] = createSignal(false);
  const [liquidReady, setLiquidReady] = createSignal(false);
  const [liquidHtmlMode, setLiquidHtmlMode] = createSignal(false);
  const [mixReady, setMixReady] = createSignal(false);
  const [intakePackages, setIntakePackages] = createSignal(false);
  const [intakeReady, setIntakeReady] = createSignal(false);
  const [metadataReady, setMetadataReady] = createSignal(false);
  const [width, setWidth] = createSignal(DRAWER_DEFAULT_WIDTH);
  const [available, setAvailable] = createSignal(window.innerWidth);
  let workspace!: HTMLElement;
  let overlays!: HTMLDivElement;
  const language = createMemo(() => preferences.value().language);
  const mapText = createMemo(() => aromaMapText(language()));
  const text = (key: LabelKey) => messages[language()][key];
  const workflow = createMemo(() => workflowText(language()));
  const pageLoadStatus = (state: ViewLoadState) => (
    <ViewLoadStatus state={state} text={workflow()} source="page-view-load" />
  );
  const drawerLoadStatus = (state: ViewLoadState) => (
    <ViewLoadStatus state={state} text={workflow()} source="drawer-view-load" />
  );
  const activity = createWorkspaceActivity({
    runtimeSettings: () => runtimeSettings.active(),
    resets: () => resets.active(),
    diagnostics: () => diagnostics.active(),
    files: () => files.active(),
    filesDirty: () => files.dirty(),
    location: () => location.active(),
    backups: () => backups.active(),
    translations: () => translations.active(),
    features: () => features.active(),
    linkOperation: () => linkOperation.busy() || qrCopy.busy(),
    network: () => network.busy(),
    networkUpdating: () => network.data()?.job.phase === "running",
    listActions: () => listActions.active(),
    shopping: () => shopping.busy(),
    critical,
    settingsCritical,
    settingsDirty,
    operation: () => operation.busy(),
    ingredients: () => store.busy(),
    calculator: () => calculator.busy(),
    calculatorRetry: () => calculator.retryPending(),
    calculatorPersistence: () => calculator.persistence.pending(),
    baseMix: () => baseMix.busy(),
    baseMixDirty: () => baseMix.dirty(),
    storage: storageBusy,
    storageDirty,
    drawerOpen: () => drawer.current() !== null,
    preferencesPending: () => preferences.pending(),
    maintenance: () => maintenance.held()
  });
  const busy = activity.busy;
  const pageBlocked = () => activity.blockedFor("page");
  const copyEntryQr: CopyEntryQr = (request, onCopied) => {
    if (busy() || pageBlocked()) return;
    void qrCopy.runAction(async () => {
      setQrCopied(false);
      await unwrap(props.bridge.copyEntryQr(request));
      setQrCopied(true);
      onCopied?.();
    });
  };
  const refreshCoordinator = createWorkspaceDataRefresh({
    ingredients: store,
    calculator,
    shopping,
    catalog,
    refreshAnalyses: () => {
      statistics.refresh();
      aromaMap.refresh();
    },
    catalogOpen: () => drawer.current()?.kind === "catalog"
  });
  const refreshMixLists = () => refreshCoordinator.refreshAfter("mix");
  const [mixReceipt, setMixReceipt] = createSignal<{
    kind: MixingPanel["kind"];
    amount: number;
    refreshFailed: boolean;
  }>();
  const refreshAfterMix = async (kind: MixingPanel["kind"], amount: number) => {
    const receipt = { kind, amount, refreshFailed: false };
    setMixReceipt(receipt);
    try {
      await refreshMixLists();
    } catch {
      setMixReceipt((current) => (current === receipt ? { ...receipt, refreshFailed: true } : current));
    }
  };
  const finishMix = (current: MixingPanel, amount: number) => {
    if (drawer.current() === current) drawer.close();
    void refreshAfterMix(current.kind, amount);
  };
  const refreshStorageLists = (assignmentsChanged: boolean) =>
    refreshCoordinator.refreshAfter(assignmentsChanged ? "storage-assignments" : "storage-context");
  const refreshCategories = () => refreshCoordinator.refreshAfter("categories");
  const refreshShoppingDetails = () => refreshCoordinator.refreshAfter("shopping-details");
  const refreshExchange = () => refreshCoordinator.refreshAfter("exchange");
  const listActionBlocked = () => activity.blockedFor("listAction");
  const listActions = createListActionStore(
    untrack(() => props.bridge),
    refreshCoordinator.afterListAction,
    listActionBlocked
  );
  const drawerListActions = createWorkspaceListActions({
    drawer,
    blocked: () => listActions.active() || listActionBlocked(),
    run: listActions.start
  });
  const finishClose = () => {
    if (critical()) return;
    drawerListActions.cancel();
    drawer.close();
  };
  const closeDrawer = () => void drawer.beforeLeave(finishClose);
  const features = createFeatureStore(
    untrack(() => props.bridge),
    refreshMixLists,
    () => activity.blockedFor("features")
  );
  const [certificateUnknown, setCertificateUnknown] = createSignal(false);
  const backups = createBackupStore(
    untrack(() => props.bridge),
    () => activity.blockedFor("backups"),
    (status) => props.onStatus(status)
  );
  const location = createLocationStore(
    untrack(() => props.bridge),
    () => activity.blockedFor("location"),
    (status) => props.onStatus(status)
  );
  const files = createDatabaseFileStore(
    untrack(() => props.bridge),
    () => activity.blockedFor("databaseFile")
  );
  const open = (panel: Panel) =>
    void drawer.beforeLeave(() => {
      if (busy()) return;
      drawerListActions.cancel();
      drawer.open(panel);
    });
  const activeSettingsDrawer = () => {
    const panel = drawer.current();
    return panel?.kind === "settings-list" ? panel.page : undefined;
  };
  const drawerSizeKey = () => {
    const panel = drawer.current();
    return panel?.kind === "settings-list" ? "settings-" + panel.page : panel?.kind;
  };
  const changesPage = (destination: PageDestination) =>
    destination.page !== page() ||
    (destination.settings !== undefined && destination.settings !== settingsPage());
  const hasOpenDrawer = () => drawer.current() !== null;
  const recipeToOpen = () => {
    const panel = drawer.current();
    if (panel?.kind === "details" && panel.recipe?.recipe.is_premix === 0) return panel.recipe.recipe.id;
  };
  const navigation = createWorkspaceNavigation({
    initialPage: untrack(() => props.detachedPage),
    busy: () => activity.blockedFor("navigation"),
    dirty: (destination) =>
      changesPage(destination) &&
      (settingsDirty() || storageDirty() || files.dirty() || (hasOpenDrawer() && drawer.dirty())),
    collapsed,
    expand: () => setCollapsed(false),
    beforeRequest: (destination, proceed) => {
      if (changesPage(destination)) void drawer.beforeLeave(proceed);
      else proceed();
    },
    beforePageChange: (destination, previous) => {
      if (destination.page !== previous && previous in listSession) {
        const entry = listSession[previous as keyof typeof listSession];
        entry.setSelected(new Set<string>());
        entry.clearSearch();
      }
      if (!changesPage(destination)) return;
      void props.bridge
        .reportRendererDiagnostic?.({ source: "navigation", page: destination.page })
        .catch(() => undefined);
      drawerListActions.cancel();
      files.discardDraft();
      if (hasOpenDrawer()) {
        if (drawer.current()?.kind === "aroma-map-details") aromaMap.clearDetails();
        drawer.close();
        drawer.discard();
      }
    },
    afterPageChange: (destination) => {
      if (window.innerWidth < 600) setCollapsed(true);
      if (destination.recipeId) void calculator.open(destination.recipeId);
    },
    openSettingsDrawer: (next) => {
      if (activeSettingsDrawer() === next) {
        if (!busy()) closeDrawer();
      } else open({ kind: "settings-list", page: next });
      if (window.innerWidth < 600) setCollapsed(true);
    }
  });
  const page = navigation.page;
  const settingsPage = navigation.settingsPage;
  createEffect(() => {
    const target = page();
    if (
      calculator.persistence.ready() &&
      (target === "recipes" || target === "premixes" || target === "liquids")
    )
      untrack(() => void calculator.ensureLists(target));
  });
  createEffect(() => {
    if (
      !props.detachedPage &&
      ((features.data()?.values.statisticsEnabled === false && page() === "statistics") ||
        (features.data()?.values.aromaMapEnabled === false && page() === "aromaMap"))
    )
      navigation.navigate("calculator");
  });
  const resets = createResetStore(
    untrack(() => props.bridge),
    refreshExchange,
    () => activity.blockedFor("reset")
  );
  const diagnostics = createDiagnosticsStore(
    untrack(() => props.bridge),
    {
      active: () => page() === "settings" && settingsPage() === "debug",
      blocked: () => activity.blockedFor("diagnostics")
    }
  );
  const statisticChoices = () => statisticsPreferences(preferences.value());
  const runtimeSettings = createRuntimeSettingsStore(
    untrack(() => props.bridge),
    async (key) => {
      if (key === "currency") await refreshExchange();
    },
    () => resets.active() || resets.blocked()
  );
  const aromaMap = createAromaMapStore(
    untrack(() => props.bridge),
    () => page() === "aromaMap" && preferences.loaded() && !preferences.pending(),
    () => features.data()?.values.aromaMapEnabled === true,
    () => preferences.value().aromaMapExcludedIds ?? [],
    () => page() === "aromaMap"
  );
  createEffect(() => {
    if (
      features.data()?.values.aromaMapEnabled === false &&
      ["aroma-map-details", "aroma-map-exclusions", "aroma-map-combination", "aroma-map-categories"].includes(
        drawer.current()?.kind ?? ""
      )
    ) {
      drawer.close();
      drawer.discard();
    }
  });
  const statistics = createStatisticsStore(
    untrack(() => props.bridge),
    {
      active: () => page() === "statistics" && preferences.loaded(),
      enabled: () => features.data()?.values.statisticsEnabled === true,
      preferences: statisticChoices,
      onDates: (range) =>
        preferences.update({ ...preferences.value(), statistics: { ...statisticChoices(), ...range } })
    }
  );
  createEffect(() => {
    if (page() === "shopping") untrack(() => void shopping.load());
  });
  const load = () =>
    operation
      .runAction(async () => {
        await translations.load();
        await preferences.load();
        translations.reconcile();
        await Promise.all([
          store.load(),
          calculator.load(),
          diagnostics.load(),
          features.load(),
          runtimeSettings.load(),
          network.load(),
          updates.load(),
          installation.load()
        ]);
      })
      .then(() => {
        if (installation.state().phase === "recovery-required" && !installation.state().error)
          void installation.recover();
      });
  createEffect(() => props.onCritical(busy() || preferences.pending() || calculator.persistence.pending()));
  const unsavedChanges = () =>
    runtimeSettings.active() ||
    resets.active() ||
    diagnostics.confirmation() ||
    diagnostics.pending() !== null ||
    files.dirty() ||
    files.pending() !== null ||
    location.preview() !== null ||
    backups.confirmation() !== null ||
    translations.confirmation() !== null ||
    drawer.dirty() ||
    baseMix.dirty() ||
    settingsDirty() ||
    storageDirty() ||
    listActions.pending() !== null ||
    features.pending() !== null;
  createEffect(() => props.onDirty(unsavedChanges()));
  const lockDisabled = () =>
    !props.status.encrypted ||
    maintenance.held() ||
    busy() ||
    preferences.pending() ||
    calculator.persistence.pending() ||
    calculator.retryPending() ||
    calculator.dirty() ||
    unsavedChanges() ||
    Boolean(navigation.pending());
  const networkPermissionDisabled = () => maintenance.held() || network.permissionDisabled();
  const toggleNetworkPermission = () => {
    if (networkPermissionDisabled()) return;
    void network.setEnabled(!network.data()?.enabled);
  };
  const [trayLockBlocked, setTrayLockBlocked] = createSignal(0);
  onMount(() => {
    const onTrayLockRequest = () => {
      if (lockDisabled()) {
        setTrayLockBlocked((value) => value + 1);
        return;
      }
      lockApp();
    };
    const stop = window.vapiDesktop?.onLockRequest?.(onTrayLockRequest);
    createEffect(() => window.vapiDesktop?.setAutomaticLockReady?.(automaticLockReady()));
    onCleanup(() => stop?.());
  });
  const lockApp = () => {
    if (lockDisabled()) return;
    void operation.runAction(async () => props.onStatus(await unwrap(props.bridge.lock())));
  };

  const maintenanceReady = () =>
    preferences.loaded() && calculator.persistence.ready() && Boolean(store.context());
  const maintenanceBlocked = () =>
    busy() ||
    updates.busy() ||
    unsavedChanges() ||
    Boolean(navigation.pending()) ||
    drawer.current() !== null ||
    calculator.retryPending() ||
    calculator.dirty() ||
    network.data()?.job.phase === "running";
  // Unsubmitted drafts may be discarded only for the user's opt-in background lock.
  // Pending or uncertain writes retain their operation identities until resolved.
  const automaticLockCanDiscard = () =>
    props.status.encrypted &&
    !storageDiscardBlocked() &&
    !drawerDiscardBlocked() &&
    !critical() &&
    !settingsCritical() &&
    !storageBusy() &&
    !operation.busy() &&
    !linkOperation.busy() &&
    !qrCopy.busy() &&
    !store.busy() &&
    !shopping.busy() &&
    !calculator.busy() &&
    !calculator.retryPending() &&
    !baseMix.busy() &&
    !baseMix.pending() &&
    !runtimeSettings.busy() &&
    !runtimeSettings.pending() &&
    !resets.busy() &&
    !resets.pending() &&
    !diagnostics.busy() &&
    !diagnostics.pending() &&
    !files.busy() &&
    !files.pending() &&
    !location.busy() &&
    !location.pending() &&
    !backups.busy() &&
    !backups.pending() &&
    !translations.busy() &&
    !translations.pending() &&
    !features.busy() &&
    !features.pending() &&
    !listActions.busy() &&
    !listActions.pending() &&
    !network.busy() &&
    !network.uncertain() &&
    network.data()?.job.phase !== "running" &&
    !updates.busy() &&
    !installation.busy() &&
    !installation.state().profileClosed;
  const automaticLockReady = () =>
    maintenanceReady() &&
    !maintenance.held() &&
    automaticLockCanDiscard() &&
    !preferences.pending() &&
    !calculator.persistence.pending() &&
    !preferences.error() &&
    !calculator.persistence.error();
  const maintenance = createRendererMaintenance({
    ready: maintenanceReady,
    blocked: maintenanceBlocked,
    canDiscard: automaticLockCanDiscard,
    flush: async () => {
      await Promise.all([preferences.flush(), calculator.persistence.flush()]);
    },
    settled: () =>
      !preferences.pending() &&
      !preferences.error() &&
      !calculator.persistence.pending() &&
      !calculator.persistence.error()
  });
  createEffect(() => {
    if (!lockDisabled()) setTrayLockBlocked(0);
  });
  createEffect(() => props.onMaintenanceState?.(maintenance.held(), maintenance.closing()));
  createEffect(() =>
    setUpdatePaused(maintenance.held() || installation.busy() || installation.state().profileClosed)
  );
  createEffect(() => props.onMaintenance?.(maintenance.handle));
  onCleanup(() => {
    maintenance.dispose();
    props.onMaintenance?.(null);
    props.onMaintenanceState?.(false, false);
  });
  createEffect(() => {
    document.documentElement.lang = preferences.value().language;
    props.onLanguage?.(preferences.value().language);
  });
  onCleanup(() => props.onLanguage?.(null));
  createEffect(() => {
    if (preferences.loaded()) props.onTheme?.(preferences.value().theme);
  });
  onMount(() => {
    void load().finally(() => setStarting(false));
    const stopObserving = observeResize([workspace], ([entry]) => {
      if (entry) setAvailable(entry.contentRect.width);
    });
    const media = window.matchMedia("(max-width: 600px)");
    const narrow = () => {
      if (media.matches) setCollapsed(true);
    };
    media.addEventListener("change", narrow);
    onCleanup(() => {
      stopObserving();
      media.removeEventListener("change", narrow);
      props.onDirty(false);
      props.onCritical(false);
    });
  });
  const [storageRevision, setStorageRevision] = createSignal(0);
  createWorkspaceRefresh({
    subscribe: (receive) => window.vapiDesktop?.onWorkspaceChanged?.(receive),
    network: network.load,
    blocked: () =>
      !preferences.loaded() || busy() || unsavedChanges() || maintenance.held() || preferences.pending(),
    refresh: (kinds, revision, active) =>
      operation.runAction(async () => {
        if (kinds.has("preferences") || kinds.has("settings")) await preferences.load();
        if (!active()) return;
        if (kinds.has("settings")) {
          await Promise.all([
            calculator.refreshDefaults(),
            runtimeSettings.load(),
            network.load(),
            features.load(),
            updates.load(),
            translations.load()
          ]);
        }
        if (!active()) return;
        if (kinds.has("data") || kinds.has("settings")) {
          await Promise.all([store.load(), calculator.refreshLists(), shopping.load()]);
          if (!active()) return;
          if (baseMix.context()) await baseMix.load();
          if (!active()) return;
          statistics.refresh();
          aromaMap.refresh();
          setStorageRevision(revision);
          await catalog.reload();
        }
        if (active()) translations.reconcile();
      })
  });
  createEffect(() => {
    document.title = `VapiCore · ${text(page())}`;
  });
  const detachedWithoutNavigation = () => Boolean(props.detachedPage && props.detachedPage !== "settings");
  const appearance = createTheme(() => preferences.value().theme);
  return (
    <CategoryImages icons={store.context()?.categoryIcons ?? {}}>
      <div
        class="app-shell application-shell"
        classList={{ "detached-workspace": detachedWithoutNavigation() }}
        style={{ ...appearance.style(), ...functionColorVariables(functionColors(preferences.value())) }}
        data-theme={appearance.mode()}
        data-palette={appearance.palette().id}
        data-density={preferences.value().density}
        data-workspace-loading={starting()}
      >
        <Show when={!detachedWithoutNavigation()}>
          <Navigation
            inert={busy() || maintenance.held()}
            onlyPage={props.detachedPage}
            menuMount={() => overlays}
            onDetach={
              window.vapiDesktop?.openPageWindow
                ? (next) =>
                    void operation.runAction(async () => {
                      const result = await window.vapiDesktop!.openPageWindow!(next);
                      if (result.error)
                        throw new ApplicationError(
                          result.error === "blocked" ? "WORKSPACE_BUSY" : "PROFILE_OPERATION_FAILED"
                        );
                    })
                : undefined
            }
            page={page()}
            statisticsEnabled={features.data()?.values.statisticsEnabled === true}
            aromaMapEnabled={features.data()?.values.aromaMapEnabled === true}
            aromaMapLabel={language() === "fr" || language() === "es" ? text("aromaMapShort") : undefined}
            settingsPage={settingsPage()}
            settingsDrawer={activeSettingsDrawer()}
            disabled={maintenance.held()}
            collapsed={collapsed()}
            settingsExpanded={navigation.settingsExpanded()}
            onToggle={() => setCollapsed(!collapsed())}
            text={text}
            onNavigate={navigation.navigate}
            onSettings={navigation.selectSettings}
          />
        </Show>
        <main
          ref={workspace}
          class="workspace"
          id="main-workspace"
          tabIndex={-1}
          inert={maintenance.held() || listActions.active()}
          aria-busy={busy()}
        >
          <div class="page-surface" inert={busy() && !storageBusy() && !settingsCritical()}>
            <Show when={detachedWithoutNavigation() && page() !== props.detachedPage}>
              <button
                type="button"
                class="detached-return"
                disabled={busy() || maintenance.held()}
                onClick={() => navigation.navigate(props.detachedPage!)}
              >
                {text(props.detachedPage!)}
              </button>
            </Show>
            <Show
              when={preferences.loaded()}
              fallback={
                <SettingsLayout title="VapiCore" settingsIcon={false}>
                  <Show
                    when={operation.error()}
                    fallback={
                      <Show when={!starting()}>
                        <StatusMessage active source="workspace-preferences-loading" level="info">
                          {workflow()("ui.common.loading")}
                        </StatusMessage>
                      </Show>
                    }
                  >
                    <StatusMessage
                      level="error"
                      actions={[
                        { id: "retry", label: workflow()("ui.common.retry"), run: () => void load() }
                      ]}
                    >
                      {errorText(operation.error()!, workflow())}
                    </StatusMessage>
                  </Show>
                </SettingsLayout>
              }
            >
              <Switch>
                <Match when={page() === "baseCalculator" && calculator.defaultsReady()}>
                  <DeferredBaseMixPanel
                    store={baseMix}
                    manufacturers={store.context()?.manufacturers ?? []}
                    preferences={preferences.value()}
                    onPreferences={preferences.update}
                    mount={() => overlays}
                    language={language()}
                    text={text}
                    workflow={workflow()}
                    blocked={maintenance.held() || drawer.current() !== null}
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="base-mix-load" />
                    )}
                  />
                </Match>
                <Match when={page() === "calculator"}>
                  <CalculatorPage
                    store={calculator}
                    productionOpen={drawer.current()?.kind === "production"}
                    ingredients={store.rows()}
                    preferences={preferences.value()}
                    text={text}
                    workflow={workflow()}
                    mount={() => overlays}
                    onPreferences={preferences.update}
                    pickerDisabled={maintenance.held() || drawer.current() !== null}
                    onHtmlNotes={() => open({ kind: "calculator-notes" })}
                    onPickRecipe={(id) => {
                      if (!busy() && !drawer.current() && !calculator.confirmReplace())
                        void calculator.open(id);
                    }}
                    storage={store.context()?.storage ?? []}
                    categories={store.context()?.categories.entries ?? []}
                    onSave={(confirm) => {
                      if (!busy() && !drawer.dirty()) void calculator.save(confirm);
                    }}
                  />
                </Match>
                <Match when={["recipes", "premixes", "liquids"].includes(page())}>
                  <Show when={page() as "recipes" | "premixes" | "liquids"} keyed>
                    {(current) => (
                      <DeferredLibraryPage
                        loadFallback={pageLoadStatus}
                        session={listSession}
                        onCopyQr={copyEntryQr}
                        onExchange={(target) => open({ kind: "exchange", target })}
                        page={current}
                        store={calculator}
                        context={store.context()}
                        preferences={preferences.value()}
                        onPreferences={preferences.update}
                        text={text}
                        workflow={workflow()}
                        mount={() => overlays}
                        onOpen={navigation.openRecipeInCalculator}
                        blocked={pageBlocked()}
                        onMetadata={(selection, action) => open({ kind: "metadata", selection, action })}
                        onPackages={(selection) => open({ kind: "packages", selection })}
                        onListAction={(selection, action) => void drawerListActions.start(selection, action)}
                        onMixRecipe={(id) => open({ kind: "production", source: { kind: "recipe", id } })}
                        onMixPremix={(id) => open({ kind: "premix-mix", id })}
                        onDetails={(id, liquid) => {
                          if (busy() || drawer.dirty()) return;
                          if (liquid) open({ kind: "liquid-details", id });
                          else
                            void operation.runAction(async () => {
                              const detail = await unwrap(props.bridge.getRecipe({ id }));
                              if (detail) {
                                drawerListActions.cancel();
                                drawer.open({ kind: "details", recipe: detail });
                              }
                            });
                        }}
                      />
                    )}
                  </Show>
                </Match>
                <Match when={page() === "ingredients"}>
                  <DeferredIngredientsPage
                    loadFallback={pageLoadStatus}
                    onCopyQr={copyEntryQr}
                    onExchange={(target) => open({ kind: "exchange", target })}
                    session={listSession}
                    store={store}
                    defaults={calculator.defaults()}
                    onMetadata={(selection, action) => open({ kind: "metadata", selection, action })}
                    onPackages={(selection) => open({ kind: "packages", selection })}
                    onListAction={(selection, action) => void drawerListActions.start(selection, action)}
                    preferences={preferences.value()}
                    text={text}
                    workflow={workflow()}
                    onPreferences={preferences.update}
                    onOpen={(row, editing) => open({ kind: "ingredient", row, editing })}
                    onAtfUsage={(id) => open({ kind: "atf-usage", id })}
                    onAromaMap={
                      features.data()?.values.aromaMapEnabled === true
                        ? (id) => {
                            aromaMap.openIngredient(id);
                            navigation.navigate("aromaMap");
                          }
                        : undefined
                    }
                    onOpenLink={(id, revision) =>
                      void linkOperation.runAction(async () => {
                        await unwrap(props.bridge.openIngredientLink({ id, revision }));
                      })
                    }
                    mount={() => overlays}
                    blocked={pageBlocked()}
                  />
                </Match>
                <Match when={page() === "shopping"}>
                  <DeferredShoppingPage
                    loadFallback={pageLoadStatus}
                    onOpenShop={(id, revision) =>
                      void linkOperation.runAction(async () => {
                        await unwrap(props.bridge.openShoppingLink({ id, revision }));
                      })
                    }
                    session={listSession}
                    store={shopping}
                    packageManagementEnabled={store.context()?.packageManagementEnabled ?? false}
                    onEdit={(id) => open({ kind: "shopping-details", id })}
                    onIntake={(ids) => open({ kind: "shopping-intake", ids })}
                    onCatalog={() => open({ kind: "catalog" })}
                    onMissingFlavors={() => open({ kind: "shopping-missing" })}
                    storage={store.context()?.storage ?? []}
                    onCatalogDragOver={(event) => {
                      if (drawer.current()?.kind === "catalog" && catalog.canDrop(event)) {
                        event.preventDefault();
                        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                      }
                    }}
                    onCatalogDrop={(event) => {
                      if (drawer.current()?.kind === "catalog") catalog.drop(event);
                    }}
                    preferences={preferences.value()}
                    onPreferences={preferences.update}
                    text={text}
                    workflow={workflow()}
                    mount={() => overlays}
                    blocked={pageBlocked()}
                    onListAction={(selection, action) => void drawerListActions.start(selection, action)}
                  />
                </Match>
                <Match when={page() === "storage"}>
                  <DeferredStoragePanel
                    loadFallback={pageLoadStatus}
                    refreshRevision={storageRevision()}
                    blocked={activity.blockedFor("storage")}
                    bridge={props.bridge}
                    preferences={preferences.value()}
                    onPreferences={preferences.update}
                    session={listSession}
                    language={preferences.value().language}
                    text={text}
                    workflow={workflow()}
                    mount={() => overlays}
                    onDirty={setStorageDirty}
                    onBusy={setStorageBusy}
                    onDiscardBlocked={setStorageDiscardBlocked}
                    onCommitted={refreshStorageLists}
                  />
                </Match>
                <Match when={page() === "aromaMap"}>
                  <Show
                    when={features.data()?.values.aromaMapEnabled === true}
                    fallback={<p>{mapText()("disabled")}</p>}
                  >
                    <DeferredAromaMapPage
                      loadFallback={(state) => (
                        <ViewLoadStatus state={state} text={workflow()} source="aroma-map-load" />
                      )}
                      store={aromaMap}
                      language={language()}
                      text={mapText()}
                      workflow={workflow()}
                      mount={() => overlays}
                      blocked={
                        busy() || (drawer.current()?.kind === "aroma-map-combination" && drawer.dirty())
                      }
                      onExclusions={() => open({ kind: "aroma-map-exclusions" })}
                      onCategories={() => open({ kind: "aroma-map-categories" })}
                      onCombination={() => open({ kind: "aroma-map-combination" })}
                      onPick={(ids) => {
                        aromaMap.openDetails(ids);
                        open({ kind: "aroma-map-details" });
                      }}
                    />
                  </Show>
                </Match>
                <Match when={page() === "statistics"}>
                  <DeferredStatisticsPage
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="statistics-load" />
                    )}
                    store={statistics}
                    preferences={statisticChoices()}
                    language={preferences.value().language}
                    title={text("statistics")}
                    text={statisticsText(preferences.value().language)}
                    workflow={workflow()}
                    mount={() => overlays}
                    blocked={busy()}
                    onFilters={() => open({ kind: "statistics-filters" })}
                    onSettings={() => navigation.selectSettings("inventory")}
                    settingsLabel={text("settings")}
                    onPreferences={(next) => preferences.update({ ...preferences.value(), statistics: next })}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "reset"}>
                  <ResetSettings store={resets} text={settingsText(preferences.value().language)} />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "info"}>
                  <DeferredInfoSettings
                    loadFallback={pageLoadStatus}
                    bridge={props.bridge}
                    text={settingsText(preferences.value().language)}
                    workflow={workflow()}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "manual"}>
                  <DeferredManualPage
                    language={language()}
                    reading={manualReading}
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="manual-load" />
                    )}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "debug"}>
                  <DeferredDiagnosticsSettings
                    loadFallback={pageLoadStatus}
                    store={diagnostics}
                    language={preferences.value().language}
                    text={diagnosticsText(preferences.value().language)}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "database"}>
                  <DeferredDatabaseSettings
                    loadFallback={pageLoadStatus}
                    files={files}
                    location={location}
                    certificateUnknown={[certificateUnknown, setCertificateUnknown]}
                    backups={backups}
                    backupText={backupText(preferences.value().language)}
                    language={preferences.value().language}
                    bridge={props.bridge}
                    status={props.status}
                    title={text("database")}
                    text={workflow()}
                    lockDisabled={lockDisabled()}
                    blocked={
                      baseMixInUse() ||
                      drawer.current() !== null ||
                      critical() ||
                      operation.busy() ||
                      preferences.pending() ||
                      store.busy() ||
                      calculator.busy()
                    }
                    onLock={lockApp}
                    onStatus={props.onStatus}
                    onCritical={setSettingsCritical}
                    onDirty={setSettingsDirty}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "importTemplates"}>
                  <DeferredImportTemplatesSettings
                    loadFallback={pageLoadStatus}
                    language={language()}
                    disabled={critical() || operation.busy() || preferences.pending()}
                    onBusy={setSettingsCritical}
                    onDownload={(request) => unwrap(props.bridge.saveImportTemplate(request))}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "inventory"}>
                  <DeferredFeatureSettings
                    loadFallback={pageLoadStatus}
                    store={features}
                    title={text("inventory")}
                    text={featureText(preferences.value().language)}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "network"}>
                  <DeferredNetworkSettings
                    loadFallback={pageLoadStatus}
                    updates={updates}
                    store={network}
                    title={text("network")}
                    text={networkText(preferences.value().language)}
                    language={preferences.value().language}
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "defaults"}>
                  <Show
                    when={calculator.persistence.ready()}
                    fallback={
                      <StatusMessage active level="info">
                        {workflow()("ui.common.loading")}
                      </StatusMessage>
                    }
                  >
                    <DeferredDefaultsSettings
                      loadFallback={pageLoadStatus}
                      bridge={props.bridge}
                      value={calculator.defaults()}
                      title={text("defaults")}
                      text={workflow()}
                      displayControls={
                        <MassUnitSettings
                          value={preferences.value().massUnit ?? DEFAULT_MASS_UNIT}
                          rounding={preferences.value().massRounding ?? DEFAULT_MASS_ROUNDING}
                          text={workflow()}
                          onChange={(massUnit) => preferences.update({ ...preferences.value(), massUnit })}
                          onRoundingChange={(massRounding) =>
                            preferences.update({ ...preferences.value(), massRounding })
                          }
                        />
                      }
                      onSaved={calculator.setDefaults}
                      onDirty={setSettingsDirty}
                      onCritical={setSettingsCritical}
                    />
                  </Show>
                </Match>
                <Match when={page() === "settings" && settingsPage() === "colors"}>
                  <DeferredColorsSettings
                    loadFallback={pageLoadStatus}
                    title={text("colors")}
                    value={functionColors(preferences.value())}
                    text={colorText(preferences.value().language)}
                    onChange={(functionColors) =>
                      preferences.update({ ...preferences.value(), functionColors })
                    }
                  />
                </Match>
                <Match when={page() === "settings" && settingsPage() === "translation"}>
                  <DeferredTranslationSettings
                    loadFallback={pageLoadStatus}
                    store={translations}
                    language={preferences.value().language}
                    onLanguage={(language) => preferences.update({ ...preferences.value(), language })}
                    text={translationText(preferences.value().language)}
                    labels={text}
                    mount={() => overlays}
                  />
                </Match>
                <Match when={page() === "settings"}>
                  <SettingsPage
                    appearanceControls={
                      <CurrencySettings
                        store={runtimeSettings}
                        text={runtimeText(preferences.value().language)}
                      />
                    }
                    appearanceFooter={
                      <>
                        <ScaleSettings store={scale} language={preferences.value().language} />
                        <NotificationSettings
                          store={runtimeSettings}
                          language={preferences.value().language}
                        />
                        <ApplicationMenuSettings
                          bridge={props.bridge}
                          text={settingsText(language())}
                          workflow={workflow()}
                        />
                        <TraySettings
                          store={runtimeSettings}
                          text={runtimeText(preferences.value().language)}
                        />
                      </>
                    }
                    languageOptions={[
                      ...APP_BUNDLED_LANGUAGE_OPTIONS.map((code) => ({ code, name: languageName(code) })),
                      ...translations
                        .data()
                        .entries.map((entry) => ({ code: entry.pack.language, name: entry.pack.name }))
                    ]}
                    page={settingsPage()}
                    theme={preferences.value().theme}
                    density={preferences.value().density}
                    language={preferences.value().language}
                    text={text}
                    onTheme={(theme) => preferences.update({ ...preferences.value(), theme })}
                    onLanguage={(language) => preferences.update({ ...preferences.value(), language })}
                    onDensity={(density) => preferences.update({ ...preferences.value(), density })}
                  />
                </Match>
                <Match when={true}>
                  <SettingsLayout title={text(page())} settingsIcon={page() === "settings"}>
                    <p>{text("pending")}</p>
                  </SettingsLayout>
                </Match>
              </Switch>
            </Show>
          </div>
          <Show when={drawer.current()}>
            {(panel) => (
              <Drawer
                autoFit
                sizeKey={drawerSizeKey()}
                titleIcon={
                  panel().kind === "settings-list" ? (
                    <img
                      class="drawer-title-icon"
                      src={`${import.meta.env.BASE_URL}ui-icons/navigation/Einstellungen.svg`}
                      width="26"
                      height="26"
                      alt=""
                      aria-hidden="true"
                    />
                  ) : undefined
                }
                contained={
                  panel().kind === "calculator-notes" ||
                  (panel().kind === "liquid-details" && liquidHtmlMode()) ||
                  panel().kind === "catalog" ||
                  panel().kind === "settings-list" ||
                  panel().kind === "aroma-map-exclusions" ||
                  panel().kind === "aroma-map-combination" ||
                  panel().kind === "aroma-map-categories"
                }
                title={
                  panel().kind === "calculator-notes" ||
                  (panel().kind === "liquid-details" && liquidHtmlMode())
                    ? workflow()("noteHtmlTitle")
                    : panel().kind === "aroma-map-categories"
                      ? mapText()("categoryFilters")
                      : panel().kind === "aroma-map-combination"
                        ? mapText()("combination")
                        : panel().kind === "aroma-map-exclusions"
                          ? mapText()("exclusions")
                          : panel().kind === "aroma-map-details"
                            ? mapText()("details")
                            : panel().kind === "shopping-missing"
                              ? workflow()("status.shoppingMissingDialogTitle")
                              : panel().kind === "statistics-filters"
                                ? statisticsText(preferences.value().language)("period") +
                                  " / " +
                                  statisticsText(preferences.value().language)("lines")
                                : panel().kind === "exchange"
                                  ? exchangeText(preferences.value().language)(
                                      (panel() as Extract<Panel, { kind: "exchange" }>).target.mode ===
                                        "import"
                                        ? "importTitle"
                                        : (panel() as Extract<Panel, { kind: "exchange" }>).target.group ===
                                            "ingredients"
                                          ? "ui.exportDialog.ingredientsTitle"
                                          : "ui.exportDialog.recipesTitle"
                                    )
                                  : panel().kind === "shopping-details"
                                    ? workflow()("ui.actions.edit")
                                    : panel().kind === "liquid-details"
                                      ? workflow()("ui.liquids.details")
                                      : panel().kind === "atf-usage"
                                        ? atfUsageText(preferences.value().language)("title")
                                        : panel().kind === "shopping-intake"
                                          ? workflow()(
                                              store.context()?.packageManagementEnabled
                                                ? "ui.packages.managerTitle"
                                                : "ui.shopping.restockWindowTitle"
                                            )
                                          : panel().kind === "catalog"
                                            ? text("catalogue")
                                            : panel().kind === "packages"
                                              ? workflow()("ui.packages.managerTitle")
                                              : panel().kind === "production"
                                                ? workflow()(
                                                    (panel() as Extract<Panel, { kind: "production" }>).source
                                                      .kind === "recipe"
                                                      ? "ui.liquids.create"
                                                      : "ui.recipePackages.destinationTitle"
                                                  )
                                                : panel().kind === "premix-mix"
                                                  ? workflow()("ui.actions.mixFromStock")
                                                  : panel().kind === "metadata"
                                                    ? workflow()(
                                                        metadataTitles[
                                                          (panel() as Extract<Panel, { kind: "metadata" }>)
                                                            .action
                                                        ],
                                                        {
                                                          count: (
                                                            panel() as Extract<Panel, { kind: "metadata" }>
                                                          ).selection.ids.length
                                                        }
                                                      )
                                                    : panel().kind === "details"
                                                      ? text("details")
                                                      : panel().kind === "settings-list"
                                                        ? text(
                                                            (
                                                              panel() as Extract<
                                                                Panel,
                                                                { kind: "settings-list" }
                                                              >
                                                            ).page
                                                          )
                                                        : text(
                                                            (
                                                              panel() as Extract<
                                                                Panel,
                                                                { kind: "ingredient" }
                                                              >
                                                            ).editing
                                                              ? (
                                                                  panel() as Extract<
                                                                    Panel,
                                                                    { kind: "ingredient" }
                                                                  >
                                                                ).row.row_revision !== undefined
                                                                ? "ingredientEdit"
                                                                : "ingredientAdd"
                                                              : "ingredientDetails"
                                                          )
                }
                width={width()}
                availableWidth={available()}
                onWidth={setWidth}
                onClose={closeDrawer}
                confirmDiscard={drawer.pending() !== null}
                onDiscard={() => {
                  if (!critical()) void drawerListActions.discard();
                }}
                onKeep={drawerListActions.keepEditing}
                text={text}
                footerVisible={
                  Boolean(recipeToOpen()) ||
                  panel().kind === "shopping-missing" ||
                  panel().kind === "exchange" ||
                  panel().kind === "shopping-details" ||
                  panel().kind === "liquid-details" ||
                  (panel().kind === "shopping-intake" && !intakePackages()) ||
                  panel().kind === "metadata" ||
                  panel().kind === "ingredient" ||
                  panel().kind === "premix-mix" ||
                  panel().kind === "production"
                }
                footer={
                  <>
                    <Show when={recipeToOpen()}>
                      {(recipeId) => (
                        <button
                          type="button"
                          data-open-recipe-calculator
                          disabled={activity.blockedFor("navigation")}
                          onClick={() => navigation.openRecipeInCalculator(recipeId())}
                        >
                          {workflow()("ui.actions.openInCalculator")}
                        </button>
                      )}
                    </Show>
                    <Show when={panel().kind === "shopping-missing"}>
                      <button type="button" disabled={critical()} onClick={closeDrawer}>
                        {workflow()("ui.actions.cancel")}
                      </button>
                      <button
                        type="submit"
                        form="shopping-missing"
                        disabled={critical() || !shoppingMissingReady()}
                      >
                        {workflow()("ui.actions.apply")}
                      </button>
                    </Show>
                    <Show when={panel().kind === "exchange"}>
                      <div class="metadata-footer-actions">
                        <button
                          type="submit"
                          form="exchange-editor"
                          data-exchange-commit={
                            (panel() as Extract<Panel, { kind: "exchange" }>).target.mode === "import"
                              ? ""
                              : undefined
                          }
                          data-exchange-export={
                            (panel() as Extract<Panel, { kind: "exchange" }>).target.mode === "export"
                              ? ""
                              : undefined
                          }
                          disabled={critical() || !exchangeReady()}
                        >
                          <Icon
                            name={
                              (panel() as Extract<Panel, { kind: "exchange" }>).target.mode === "import"
                                ? "import"
                                : "export"
                            }
                          />
                          {exchangeText(preferences.value().language)(
                            (panel() as Extract<Panel, { kind: "exchange" }>).target.mode === "import"
                              ? "commit"
                              : "export"
                          )}
                        </button>
                      </div>
                    </Show>
                    <Show when={panel().kind === "shopping-details"}>
                      <div class="metadata-footer-actions">
                        <button type="button" disabled={critical()} onClick={closeDrawer}>
                          {workflow()("ui.actions.cancel")}
                        </button>
                        <SaveButton
                          type="submit"
                          form="shopping-details-editor"
                          disabled={critical() || !shoppingDetailsReady()}
                        >
                          {text("save")}
                        </SaveButton>
                      </div>
                    </Show>
                    <Show when={panel().kind === "liquid-details"}>
                      <div class="metadata-footer-actions">
                        <button type="button" disabled={critical()} onClick={closeDrawer}>
                          {workflow()("ui.actions.cancel")}
                        </button>
                        <SaveButton
                          type="submit"
                          form="liquid-details-editor"
                          disabled={critical() || !liquidReady()}
                        >
                          {text("save")}
                        </SaveButton>
                      </div>
                    </Show>
                    <Show when={panel().kind === "shopping-intake" && !intakePackages()}>
                      <div class="metadata-footer-actions">
                        <button type="button" disabled={critical()} onClick={closeDrawer}>
                          {workflow()("ui.actions.cancel")}
                        </button>
                        <button type="submit" form="shopping-intake" disabled={critical() || !intakeReady()}>
                          {workflow()("ui.shopping.applyRestock")}
                        </button>
                      </div>
                    </Show>
                    <Show when={panel().kind === "metadata"}>
                      <div class="metadata-footer-actions">
                        <button type="button" disabled={critical()} onClick={closeDrawer}>
                          {workflow()("ui.actions.cancel")}
                        </button>
                        <button
                          type="submit"
                          form="metadata-editor"
                          disabled={critical() || !metadataReady()}
                        >
                          {workflow()("ui.actions.apply")}
                        </button>
                      </div>
                    </Show>
                    <Show when={panel().kind === "production"}>
                      <SaveButton type="submit" form="recipe-production" disabled={critical() || !mixReady()}>
                        {(panel() as Extract<Panel, { kind: "production" }>).source.kind === "recipe"
                          ? workflow()("ui.liquids.create")
                          : text("save")}
                      </SaveButton>
                    </Show>
                    <Show when={panel().kind === "premix-mix"}>
                      <button type="submit" form="premix-stock-mix" disabled={critical() || !mixReady()}>
                        <Icon name="reset" />
                        {workflow()("ui.actions.mixFromStock")}
                      </button>
                    </Show>
                    <Show when={panel().kind === "ingredient"}>
                      <Show
                        when={(panel() as Extract<Panel, { kind: "ingredient" }>).editing}
                        fallback={
                          <button
                            type="button"
                            onClick={() => {
                              const current = panel();
                              if (current.kind === "ingredient") open({ ...current, editing: true });
                            }}
                          >
                            <Icon name="edit" />
                            {text("edit")}
                          </button>
                        }
                      >
                        <SaveButton type="submit" form="real-ingredient-editor" disabled={critical()}>
                          {text("save")}
                        </SaveButton>
                      </Show>
                    </Show>
                  </>
                }
              >
                <Show
                  when={
                    panel().kind === "shopping-intake"
                      ? (panel() as Extract<Panel, { kind: "shopping-intake" }>)
                      : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredIntakePanel
                      loadFallback={drawerLoadStatus}
                      bridge={props.bridge}
                      ids={current.ids}
                      language={preferences.value().language}
                      text={text}
                      workflow={workflow()}
                      mount={() => overlays}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onPrepareClose={drawer.setPrepareClose}
                      onPackageMode={setIntakePackages}
                      onReady={setIntakeReady}
                      onCommitted={refreshMixLists}
                    />
                  )}
                </Show>
                <Show when={panel().kind === "catalog"}>
                  <DeferredCatalogPanel
                    loadFallback={drawerLoadStatus}
                    store={catalog}
                    preferences={preferences.value()}
                    onPreferences={preferences.update}
                    text={text}
                    workflow={workflow()}
                    mount={() => overlays}
                    onBusy={setCritical}
                  />
                </Show>
                <Show when={panel().kind === "shopping-missing"}>
                  <DeferredShoppingMissingPanel
                    loadFallback={drawerLoadStatus}
                    bridge={props.bridge}
                    preferences={preferences.value()}
                    text={text}
                    workflow={workflow()}
                    mount={() => overlays}
                    onBusy={setCritical}
                    onReady={setShoppingMissingReady}
                    onCommitted={refreshShopping}
                  />
                </Show>
                <Show
                  when={
                    panel().kind === "packages" ? (panel() as Extract<Panel, { kind: "packages" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredPackagePanel
                      loadFallback={drawerLoadStatus}
                      bridge={props.bridge}
                      selection={current.selection}
                      language={preferences.value().language}
                      text={text}
                      workflow={workflow()}
                      mount={() => overlays}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onPrepareClose={drawer.setPrepareClose}
                      onCommitted={refreshMixLists}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "metadata" ? (panel() as Extract<Panel, { kind: "metadata" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredMetadataPanel
                      loadFallback={drawerLoadStatus}
                      mount={() => overlays}
                      bridge={props.bridge}
                      selection={current.selection}
                      action={current.action}
                      language={preferences.value().language}
                      text={text}
                      workflow={workflow()}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onDiscardBlocked={setDrawerDiscardBlocked}
                      onReady={setMetadataReady}
                      onCommitted={refreshMixLists}
                      onApplied={() => {
                        if (drawer.current() === current) drawer.close();
                      }}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "exchange" ? (panel() as Extract<Panel, { kind: "exchange" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredExchangePanel
                      loadFallback={(state) => (
                        <ViewLoadStatus state={state} text={workflow()} source="exchange-load" />
                      )}
                      bridge={props.bridge}
                      target={current.target}
                      language={preferences.value().language}
                      text={text}
                      workflow={workflow()}
                      mount={() => overlays}
                      onBusy={setCritical}
                      onDirty={drawer.setDirty}
                      onReady={setExchangeReady}
                      onCommitted={refreshExchange}
                      onTemplates={() => navigation.selectSettings("importTemplates")}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "production" ? (panel() as Extract<Panel, { kind: "production" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredProductionPanel
                      loadFallback={drawerLoadStatus}
                      bridge={props.bridge}
                      source={current.source}
                      language={preferences.value().language}
                      labels={text}
                      massUnit={preferences.value().massUnit}
                      massRounding={preferences.value().massRounding}
                      text={workflow()}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onDiscardBlocked={setDrawerDiscardBlocked}
                      onReady={setMixReady}
                      onCommitted={(amount) => finishMix(current, amount)}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "premix-mix" ? (panel() as Extract<Panel, { kind: "premix-mix" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredPremixMixPanel
                      loadFallback={drawerLoadStatus}
                      bridge={props.bridge}
                      massUnit={preferences.value().massUnit}
                      massRounding={preferences.value().massRounding}
                      recipeId={current.id}
                      language={preferences.value().language}
                      text={text}
                      workflow={workflow()}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onDiscardBlocked={setDrawerDiscardBlocked}
                      onReady={setMixReady}
                      onCommitted={(result) => finishMix(current, result.targetMl)}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "atf-usage" ? (panel() as Extract<Panel, { kind: "atf-usage" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredAtfUsagePanel
                      loadFallback={(state) => (
                        <ViewLoadStatus state={state} text={workflow()} source="atf-usage-load" />
                      )}
                      bridge={props.bridge}
                      ingredientId={current.id}
                      language={preferences.value().language}
                      onUpdated={() => void store.load()}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "shopping-details"
                      ? (panel() as Extract<Panel, { kind: "shopping-details" }>)
                      : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredShoppingDetailsPanel
                      loadFallback={drawerLoadStatus}
                      language={preferences.value().language}
                      bridge={props.bridge}
                      id={current.id}
                      text={text}
                      workflow={workflow()}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onReady={setShoppingDetailsReady}
                      onCommitted={refreshShoppingDetails}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "liquid-details"
                      ? (panel() as Extract<Panel, { kind: "liquid-details" }>)
                      : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredLiquidDetailsPanel
                      loadFallback={drawerLoadStatus}
                      bridge={props.bridge}
                      id={current.id}
                      language={preferences.value().language}
                      text={text}
                      workflow={workflow()}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onReady={setLiquidReady}
                      onHtmlMode={setLiquidHtmlMode}
                      onCommitted={calculator.refreshLists}
                    />
                  )}
                </Show>
                <Show
                  when={panel().kind === "details" ? (panel() as Extract<Panel, { kind: "details" }>) : null}
                  keyed
                >
                  {(current) => (
                    <DeferredRecipeDetails
                      loadFallback={drawerLoadStatus}
                      bridge={props.bridge}
                      massUnit={preferences.value().massUnit}
                      massRounding={preferences.value().massRounding}
                      packageManagementEnabled={calculator.context()?.recipePackageManagementEnabled ?? false}
                      recipe={current.recipe}
                      ingredients={store.rows()}
                      text={text}
                      workflow={workflow()}
                      language={preferences.value().language}
                    />
                  )}
                </Show>
                <Show
                  when={
                    panel().kind === "ingredient" ? (panel() as Extract<Panel, { kind: "ingredient" }>) : null
                  }
                  keyed
                >
                  {(current) => (
                    <DeferredIngredientEditor
                      bridge={props.bridge}
                      loadFallback={(state) => (
                        <ViewLoadStatus state={state} text={workflow()} source="ingredient-load" />
                      )}
                      mount={() => overlays}
                      language={preferences.value().language}
                      row={current.row}
                      defaults={calculator.defaults()}
                      editing={current.editing}
                      context={store.context()!}
                      text={workflow()}
                      onDirty={drawer.setDirty}
                      onBusy={setCritical}
                      onDiscardBlocked={setDrawerDiscardBlocked}
                      onSave={store.save}
                    />
                  )}
                </Show>
                <Show when={panel().kind === "calculator-notes"}>
                  <CalculatorNotesPanel
                    store={calculator}
                    text={workflow()}
                    blocked={busy() || maintenance.held()}
                  />
                </Show>
                <Show when={panel().kind === "aroma-map-details"}>
                  <DeferredAromaMapDetails
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="aroma-map-details-load" />
                    )}
                    store={aromaMap}
                    text={mapText()}
                    language={language()}
                    onCenter={(id) => {
                      aromaMap.setCenter(id);
                      drawer.close();
                    }}
                  />
                </Show>
                <Show when={panel().kind === "aroma-map-categories"}>
                  <DeferredAromaMapCategories
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="aroma-map-categories-load" />
                    )}
                    store={aromaMap}
                    categories={store.context()?.categories.entries ?? []}
                    text={mapText()}
                    language={language()}
                    disabled={busy() || features.data()?.values.aromaMapEnabled !== true}
                  />
                </Show>
                <Show when={panel().kind === "aroma-map-combination"}>
                  <DeferredAromaMapCombination
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="aroma-map-combination-load" />
                    )}
                    rows={aromaMap.choices()?.rows ?? []}
                    selectedIds={
                      aromaMap.selection().combinationIds.length
                        ? aromaMap.selection().combinationIds
                        : aromaMap.selection().focusId &&
                            aromaMap.nodeById(aromaMap.selection().focusId!)?.kind === "Flavor"
                          ? [aromaMap.selection().focusId!]
                          : []
                    }
                    excludedIds={preferences.value().aromaMapExcludedIds ?? []}
                    text={mapText()}
                    language={language()}
                    disabled={busy() || aromaMap.pending() || !!aromaMap.confirmation()}
                    onDirty={drawer.setDirty}
                    onApply={aromaMap.setCombination}
                  />
                </Show>
                <Show when={panel().kind === "aroma-map-exclusions"}>
                  <DeferredAromaMapExclusions
                    loadFallback={(state) => (
                      <ViewLoadStatus state={state} text={workflow()} source="aroma-map-exclusions-load" />
                    )}
                    rows={aromaMap.choices()?.rows ?? []}
                    excludedIds={preferences.value().aromaMapExcludedIds ?? []}
                    text={mapText()}
                    language={language()}
                    disabled={busy() || !!preferences.error()}
                    onChange={(aromaMapExcludedIds) =>
                      preferences.update({ ...preferences.value(), aromaMapExcludedIds })
                    }
                  />
                </Show>
                <Show when={panel().kind === "statistics-filters"}>
                  <DeferredStatisticsFilters
                    loadFallback={drawerLoadStatus}
                    store={statistics}
                    preferences={statisticChoices()}
                    language={preferences.value().language}
                    text={statisticsText(preferences.value().language)}
                    onPreferences={(statistics) => preferences.update({ ...preferences.value(), statistics })}
                  />
                </Show>
                <Show
                  when={
                    panel().kind === "settings-list"
                      ? (panel() as Extract<Panel, { kind: "settings-list" }>)
                      : null
                  }
                >
                  {(current) => (
                    <Switch>
                      <Match when={current().page === "manufacturers"}>
                        <DeferredManufacturerPanel
                          loadFallback={drawerLoadStatus}
                          bridge={props.bridge}
                          language={preferences.value().language}
                          text={text}
                          workflow={workflow()}
                          mount={() => overlays}
                          onDirty={drawer.setDirty}
                          onBusy={setCritical}
                          onCommitted={refreshShoppingDetails}
                        />
                      </Match>
                      <Match when={current().page === "categories"}>
                        <DeferredCategoryPanel
                          loadFallback={drawerLoadStatus}
                          bridge={props.bridge}
                          language={preferences.value().language}
                          text={text}
                          workflow={workflow()}
                          mount={() => overlays}
                          onDirty={drawer.setDirty}
                          onBusy={setCritical}
                          onCommitted={refreshCategories}
                        />
                      </Match>
                    </Switch>
                  )}
                </Show>
              </Drawer>
            )}
          </Show>
          <Show when={navigation.pending()}>
            <SettingsLeavePrompt
              text={text}
              busy={settingsCritical() || storageBusy()}
              onKeep={navigation.keepEditing}
              onDiscard={navigation.discard}
            />
          </Show>
          <div ref={overlays} class="overlay-root">
            <ActionFeedback language={preferences.value().language} savedLabel={workflow()("saved")} />
          </div>
        </main>
        <ResetStatus store={resets} text={settingsText(preferences.value().language)} workflow={workflow()} />
        <RuntimeSettingsStatus
          store={runtimeSettings}
          text={runtimeText(preferences.value().language)}
          workflow={workflow()}
        />
        <DiagnosticsStatus
          store={diagnostics}
          text={diagnosticsText(preferences.value().language)}
          workflow={workflow()}
          quietLoading={starting()}
        />
        <FeatureStatus
          store={features}
          text={featureText(preferences.value().language)}
          workflow={workflow()}
          quietLoading={starting()}
        />
        <Show when={props.status.backupProtectionWarning}>
          <StatusMessage level="warning" source="backup-protection">
            {workflow()("protectionWarning")}
          </StatusMessage>
        </Show>
        <DatabaseFileStatus store={files} language={preferences.value().language} />
        <LocationStatus store={location} language={preferences.value().language} />
        <BackupStatus
          store={backups}
          text={backupText(preferences.value().language)}
          language={preferences.value().language}
          workflow={workflow()}
        />
        <TranslationStatus
          store={translations}
          text={translationText(preferences.value().language)}
          workflow={workflow()}
          quietLoading={starting()}
        />
        <NetworkStatus
          store={network}
          text={networkText(preferences.value().language)}
          quietLoading={starting()}
        />
        <UpdateStatus store={updates} text={updateText(language())} />
        <InstallationStatus store={installation} text={updateText(language())} />
        <ScaleStatus store={scale} language={preferences.value().language} workflow={workflow()} />
        <Show when={preferences.error()}>
          <StatusMessage
            level="error"
            source="preferences"
            active={preferences.pending()}
            actions={[
              {
                id: "retry",
                label: workflow()("ui.common.retry"),
                run: () => void preferences.retry(),
                disabled: busy()
              },
              {
                id: "discard",
                label: text("discard"),
                run: () => void operation.runAction(preferences.discard),
                disabled: busy()
              }
            ]}
          >
            {errorText(preferences.error()!, workflow())}
          </StatusMessage>
        </Show>
        <Show when={operation.error() && preferences.loaded()}>
          <StatusMessage level="error">{errorText(operation.error()!, workflow())}</StatusMessage>
        </Show>
        <Show when={calculator.persistence.error()}>
          <StatusMessage
            level="error"
            source="calculator-draft"
            active={calculator.persistence.pending()}
            actions={[
              {
                id: "retry",
                label: workflow()("ui.common.retry"),
                run: () => void calculator.persistence.flush()
              }
            ]}
          >
            {workflow()("draftSaveFailed")}
          </StatusMessage>
        </Show>
        <Show when={calculator.error() && !calculator.persistence.ready()}>
          <StatusMessage
            level="error"
            source="calculator-load"
            actions={[
              {
                id: "retry",
                label: workflow()("ui.common.retry"),
                run: () => void calculator.load(),
                disabled: calculator.busy()
              }
            ]}
          >
            {errorText(calculator.error()!, workflow())}
          </StatusMessage>
        </Show>
        <ListActionStatus store={listActions} text={text} workflow={workflow()} />
        <Show when={mixReceipt()} keyed>
          {(receipt) => (
            <StatusMessage
              level={receipt.refreshFailed ? "warning" : "success"}
              source={receipt.kind === "production" ? "production-result" : "premix-result"}
              actions={
                receipt.refreshFailed
                  ? [
                      {
                        id: "refresh",
                        label: workflow()("refresh"),
                        run: () => void refreshAfterMix(receipt.kind, receipt.amount),
                        disabled: busy()
                      }
                    ]
                  : undefined
              }
            >
              {receipt.refreshFailed
                ? workflow()("metadataRefreshFailed")
                : workflow()(
                    receipt.kind === "production" ? "ui.recipeMix.completed" : "ui.premixMix.completed",
                    {
                      amount: formatCalculation(receipt.amount, language())
                    }
                  )}
            </StatusMessage>
          )}
        </Show>
        <Show when={qrCopied()}>
          <StatusMessage source="qr-direct-copy" level="success">
            {recipeQrText(preferences.value().language)("status.qrCopySuccess")}
          </StatusMessage>
        </Show>
        <Show when={qrCopy.error()}>
          {(code) => (
            <StatusMessage source="qr-direct-error" level="error">
              {exchangeActionError(code(), preferences.value().language, workflow())}
            </StatusMessage>
          )}
        </Show>
        <Show when={linkOperation.error()}>
          {(code) => (
            <StatusMessage source="saved-link-error" level="error">
              {exchangeActionError(code(), preferences.value().language, workflow())}
            </StatusMessage>
          )}
        </Show>
        <Show when={trayLockBlocked()} keyed>
          {(_request) => (
            <StatusMessage level="warning" source="tray-lock-blocked">
              {workflow()("closeBlocked")}
            </StatusMessage>
          )}
        </Show>
        <StatusBar
          text={text}
          actionsDisabled={maintenance.held()}
          trailingActions={
            <>
              <button
                type="button"
                class="icon-button"
                data-footer-network
                aria-label={networkText(language())("networkToggle")}
                title={networkText(language())(network.data()?.enabled ? "disableNetwork" : "enableNetwork")}
                aria-pressed={network.data()?.enabled ?? false}
                disabled={networkPermissionDisabled()}
                onClick={toggleNetworkPermission}
              >
                <Icon name="networkAccess" />
              </button>
              <button
                type="button"
                class="icon-button"
                data-footer-lock
                aria-label={workflow()("lock")}
                title={workflow()("lock")}
                disabled={lockDisabled()}
                onClick={lockApp}
              >
                <Icon name="footerLock" />
              </button>
            </>
          }
          networkEnabled={network.uncertain() ? undefined : network.data()?.enabled}
          policy={runtimeSettings.data()?.values}
        >
          <UpdateIndicator
            store={updates}
            text={updateText(language())}
            disabled={maintenance.held() || busy() || Boolean(navigation.pending())}
          />
          <InstallationActions
            store={installation}
            update={updates.data()}
            text={updateText(language())}
            disabled={busy() || updates.busy() || maintenance.held()}
          />
        </StatusBar>
      </div>
    </CategoryImages>
  );
}
import { createResetStore } from "./settings/reset-store";
import { ResetSettings, ResetStatus } from "./settings/ResetSettings";
import { settingsText } from "./settings/text";
import { createRuntimeSettingsStore } from "./settings/runtime-store";
import { ApplicationMenuSettings } from "./settings/ApplicationMenuSettings";
import { NotificationSettings } from "./settings/NotificationSettings";
import {
  CurrencySettings,
  TraySettings,
  RuntimeSettingsStatus,
  runtimeText
} from "./settings/RuntimeSettings";
import { createScaleStore } from "./settings/scale-store";
import { ScaleSettings, ScaleStatus } from "./settings/ScaleSettings";
