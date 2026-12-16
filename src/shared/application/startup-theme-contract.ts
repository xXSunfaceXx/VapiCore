import { z } from "zod";
import {
  DEFAULT_UI_THEME,
  UI_THEME_PREFERENCES,
  resolveUiThemePalette,
  type UiThemePreference
} from "../ui-theme";

export const startupThemeChannel = "vapicore:startup-theme";
export const startupThemeSchema = z.enum(UI_THEME_PREFERENCES);
export const startupThemeFileSchema = z.object({ version: z.literal(1), theme: startupThemeSchema }).strict();

export function readStartupTheme(read: () => unknown): UiThemePreference {
  try {
    const value = startupThemeSchema.safeParse(read());
    return value.success ? value.data : DEFAULT_UI_THEME;
  } catch {
    return DEFAULT_UI_THEME;
  }
}

export function startupThemeBackground(theme: UiThemePreference, systemDark: boolean): string {
  const palette = resolveUiThemePalette(theme, systemDark);
  return palette.id === "dark" ? "#252525" : palette.id === "light" ? "#f3f3f3" : palette.tokens["--bg"];
}
