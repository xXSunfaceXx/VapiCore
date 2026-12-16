import type { SettingsPage } from "./components/Navigation";

export type SettingsDrawerPage = Extract<SettingsPage, "manufacturers" | "categories">;

export function isSettingsDrawerPage(page: SettingsPage): page is SettingsDrawerPage {
  return page === "manufacturers" || page === "categories";
}
