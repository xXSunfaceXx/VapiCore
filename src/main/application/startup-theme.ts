import { DEFAULT_UI_THEME, type UiThemePreference } from "../../shared/ui-theme";
import { startupThemeFileSchema } from "../../shared/application/startup-theme-contract";
import { createStartupCache } from "./startup-cache";

export const STARTUP_THEME_FILE = "startup-theme.json";

export function createStartupTheme(directory: string) {
  const cache = createStartupCache(directory, STARTUP_THEME_FILE, startupThemeFileSchema);
  return {
    get: (): UiThemePreference => cache.get()?.theme ?? DEFAULT_UI_THEME,
    save: (theme: UiThemePreference) => cache.save({ version: 1, theme })
  };
}
