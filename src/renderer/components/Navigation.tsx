import { ContextMenu } from "./ContextMenu";
import { isSettingsDrawerPage, type SettingsDrawerPage } from "../settings-navigation";
import { For, Show, createEffect, createSignal } from "solid-js";
import type { LabelKey, Language } from "../labels";

export const pages = [
  "calculator",
  "baseCalculator",
  "ingredients",
  "recipes",
  "premixes",
  "liquids",
  "shopping",
  "storage",
  "statistics",
  "aromaMap",
  "labels",
  "settings"
] as const;
export type PageId = (typeof pages)[number];
const navigationIcons: Record<PageId, string> = {
  calculator: "Rechner",
  baseCalculator: "Basenrechner",
  ingredients: "Zutaten",
  recipes: "Rezepte",
  premixes: "Premixe",
  liquids: "Liquids",
  shopping: "Kaufliste",
  storage: "Lagermanager",
  statistics: "Statistik",
  aromaMap: "Aromakarte",
  labels: "Etiketten",
  settings: "Einstellungen"
};
export const settingsGroups = [
  { label: "display", pages: ["appearance", "translation", "colors"] },
  { label: "features", pages: ["inventory", "importTemplates", "reset", "network"] },
  {
    label: "organization",
    pages: ["manufacturers", "categories", "defaults", "database", "debug", "manual", "info"]
  }
] as const;
export type SettingsPage = (typeof settingsGroups)[number]["pages"][number];

export function Navigation(props: {
  page: PageId;
  settingsPage: SettingsPage;
  settingsDrawer?: SettingsDrawerPage;
  disabled?: boolean;
  inert?: boolean;
  collapsed: boolean;
  settingsExpanded: boolean;
  onlyPage?: PageId;
  statisticsEnabled?: boolean;
  aromaMapEnabled?: boolean;
  language?: Language;
  onDetach?: (page: PageId) => void;
  menuMount?: () => HTMLElement;
  onToggle: () => void;
  onNavigate: (page: PageId) => void;
  onSettings: (page: SettingsPage) => void;
  text: (key: LabelKey) => string;
}) {
  const [menu, setMenu] = createSignal<{ page: PageId; x: number; y: number } | null>(null);
  const tabLabel = (page: PageId) => {
    const compact = props.language === "fr" || props.language === "es";
    return props.text(compact && page === "aromaMap" ? "aromaMapShort" : page);
  };
  const visible = (page: PageId) =>
    page === "aromaMap"
      ? props.aromaMapEnabled === true
      : page !== "statistics" || props.statisticsEnabled !== false;
  createEffect(() => {
    if (menu() && !visible(menu()!.page)) setMenu(null);
  });
  return (
    <nav
      inert={props.inert}
      class="navigation"
      classList={{ "is-collapsed": props.collapsed }}
      aria-label={props.text("navigation")}
    >
      <div class="navigation-heading">
        <button
          type="button"
          class="icon-button navigation-toggle"
          aria-label={props.text(props.collapsed ? "expand" : "collapse")}
          title={props.text(props.collapsed ? "expand" : "collapse")}
          aria-expanded={!props.collapsed}
          onClick={() => props.onToggle()}
        >
          <img
            class="navigation-toggle-icon"
            src={`${import.meta.env.BASE_URL}ui-icons/navigation/Seitenleiste-${props.collapsed ? "auf" : "zu"}.svg`}
            alt=""
            aria-hidden="true"
            draggable={false}
            width="26"
            height="26"
          />
        </button>
      </div>
      <div class="navigation-scroll">
        <For each={(props.onlyPage ? [props.onlyPage] : pages).filter(visible)}>
          {(page) => (
            <button
              type="button"
              class="navigation-item"
              data-page={page}
              disabled={props.disabled}
              aria-current={props.page === page ? "page" : undefined}
              aria-label={props.text(page)}
              title={props.text(page)}
              aria-expanded={page === "settings" ? props.settingsExpanded && !props.collapsed : undefined}
              onContextMenu={(event) => {
                if (!props.onDetach || props.disabled) return;
                event.preventDefault();
                setMenu({ page, x: event.clientX, y: event.clientY });
              }}
              onKeyDown={(event) => {
                if (
                  !props.onDetach ||
                  props.disabled ||
                  !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
                )
                  return;
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                setMenu({ page, x: rect.left, y: rect.bottom });
              }}
              onClick={() => props.onNavigate(page)}
            >
              <span class="navigation-icon">
                <img
                  class="navigation-logo"
                  src={`${import.meta.env.BASE_URL}ui-icons/navigation/${navigationIcons[page]}.svg`}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  width="44"
                  height="44"
                />
              </span>
              <span class="navigation-label">{tabLabel(page).toUpperCase()}</span>
            </button>
          )}
        </For>
        <Show when={props.settingsExpanded && !props.collapsed}>
          <div class="settings-navigation">
            <For each={settingsGroups}>
              {(group) => (
                <section>
                  <h2>{props.text(group.label)}</h2>
                  <For each={group.pages}>
                    {(page) => (
                      <button
                        type="button"
                        data-settings-page={page}
                        title={props.text(page)}
                        disabled={props.disabled}
                        aria-haspopup={isSettingsDrawerPage(page) ? "dialog" : undefined}
                        aria-expanded={isSettingsDrawerPage(page) ? props.settingsDrawer === page : undefined}
                        aria-controls={props.settingsDrawer === page ? "active-drawer" : undefined}
                        aria-current={
                          !props.settingsDrawer &&
                          props.page === "settings" &&
                          !isSettingsDrawerPage(page) &&
                          props.settingsPage === page
                            ? "page"
                            : undefined
                        }
                        onClick={() => props.onSettings(page)}
                      >
                        {props.text(page)}
                      </button>
                    )}
                  </For>
                </section>
              )}
            </For>
          </div>
        </Show>
      </div>
      <Show when={menu() && visible(menu()!.page) ? menu() : null}>
        {(entry) => (
          <ContextMenu
            x={entry().x}
            y={entry().y}
            mount={props.menuMount?.() ?? document.body}
            onClose={() => setMenu(null)}
            actions={(() => {
              const page = entry().page;
              return [
                {
                  label: props.text("openPageWindow"),
                  icon: "detach",
                  run: () => {
                    if (!props.disabled && visible(page)) props.onDetach?.(page);
                  }
                }
              ];
            })()}
          />
        )}
      </Show>
    </nav>
  );
}
