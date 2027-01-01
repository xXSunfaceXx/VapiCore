import { batch, createSignal } from "solid-js";
import type { LabelEntry } from "./application/labels/entry";
import type { PageId, SettingsPage } from "./components/Navigation";
import { createNavigationGuard } from "./navigation-guard";
import { isSettingsDrawerPage, type SettingsDrawerPage } from "./settings-navigation";

export type PageDestination = {
  page: PageId;
  settings?: SettingsPage;
  recipeId?: string;
  labelEntry?: LabelEntry;
};

export function createWorkspaceNavigation(options: {
  initialPage?: PageId;
  busy: () => boolean;
  dirty: (destination: PageDestination) => boolean;
  collapsed: () => boolean;
  expand: () => void;
  afterPageChange: (destination: PageDestination) => void;
  beforeRequest?: (destination: PageDestination, proceed: () => void) => void;
  beforePageChange: (destination: PageDestination, previous: PageId) => void;
  openSettingsDrawer: (page: SettingsDrawerPage) => void;
}) {
  const [page, setPage] = createSignal<PageId>(options.initialPage ?? "calculator");
  const [settingsPage, setSettingsPage] = createSignal<SettingsPage>("appearance");
  const [settingsExpanded, setSettingsExpanded] = createSignal(options.initialPage === "settings");
  const guard = createNavigationGuard<PageDestination>({
    busy: options.busy,
    dirty: options.dirty,
    apply: (destination) =>
      batch(() => {
        options.beforePageChange(destination, page());
        if (destination.settings) setSettingsPage(destination.settings);
        setPage(destination.page);
        setSettingsExpanded(destination.page === "settings");
        options.afterPageChange(destination);
      })
  });
  const request = (destination: PageDestination) => {
    if (options.beforeRequest) options.beforeRequest(destination, () => guard.request(destination));
    else guard.request(destination);
  };
  return {
    page,
    settingsPage,
    settingsExpanded,
    pending: guard.pending,
    keepEditing: guard.keepEditing,
    discard: guard.discard,
    openLabel: (labelEntry: LabelEntry) => request({ page: "labels", labelEntry }),
    openRecipeInCalculator: (recipeId: string) => request({ page: "calculator", recipeId }),
    navigate: (next: PageId) => {
      if (next === "settings") {
        setSettingsExpanded(options.collapsed() || !settingsExpanded());
        options.expand();
      } else request({ page: next });
    },
    selectSettings: (next: SettingsPage) => {
      if (isSettingsDrawerPage(next)) options.openSettingsDrawer(next);
      else request({ page: "settings", settings: next });
    }
  };
}
