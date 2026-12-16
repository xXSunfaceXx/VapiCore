export const DEFAULT_UI_THEME = "dark-midnight" as const;

export const UI_THEME_PREFERENCES = [
  "system",
  "light",
  "light-frost",
  "light-sky",
  "light-lavender",
  "light-rose",
  "dark",
  "dark-midnight",
  "dark-graphite",
  "dark-violet",
  "dark-steel"
] as const;

export type UiThemePreference = (typeof UI_THEME_PREFERENCES)[number];
export type ResolvedUiTheme = "light" | "dark";
export type UiThemePaletteId = Exclude<UiThemePreference, "system">;
export type UiThemeOptionGroup = "system" | ResolvedUiTheme;

export const UI_THEME_OPTIONS: ReadonlyArray<{
  value: UiThemePreference;
  group: UiThemeOptionGroup;
  labelKey: string;
}> = [
  { value: "system", group: "system", labelKey: "themeSystem" },
  { value: "light", group: "light", labelKey: "themeLight" },
  { value: "light-frost", group: "light", labelKey: "themeLightFrost" },
  { value: "light-sky", group: "light", labelKey: "themeLightSky" },
  { value: "light-lavender", group: "light", labelKey: "themeLightLavender" },
  { value: "light-rose", group: "light", labelKey: "themeLightRose" },
  { value: "dark", group: "dark", labelKey: "themeDark" },
  { value: "dark-midnight", group: "dark", labelKey: "themeDarkMidnight" },
  { value: "dark-graphite", group: "dark", labelKey: "themeDarkGraphite" },
  { value: "dark-violet", group: "dark", labelKey: "themeDarkViolet" },
  { value: "dark-steel", group: "dark", labelKey: "themeDarkSteel" }
];

type UiThemeTokenName =
  | "--bg"
  | "--card"
  | "--text"
  | "--muted"
  | "--border"
  | "--accent"
  | "--accent-soft"
  | "--danger"
  | "--section-mix"
  | "--section-premix"
  | "--table-stripe"
  | "--button-primary-bg"
  | "--button-primary-bg-hover"
  | "--button-primary-border"
  | "--button-primary-text"
  | "--button-selected-bg"
  | "--button-selected-border"
  | "--button-selected-text"
  | "--button-positive-bg"
  | "--button-positive-border"
  | "--button-positive-text";

export type UiThemeTokenMap = Readonly<Record<UiThemeTokenName, string>>;

export type UiThemePaletteDefinition = Readonly<{
  id: UiThemePaletteId;
  mode: ResolvedUiTheme;
  tokens: UiThemeTokenMap;
}>;

export const UI_THEME_PALETTES: Readonly<Record<UiThemePaletteId, UiThemePaletteDefinition>> = {
  light: {
    id: "light",
    mode: "light",
    tokens: {
      "--bg": "#f9fafb",
      "--card": "#ffffff",
      "--text": "#0f172a",
      "--muted": "#475569",
      "--border": "#e2e8f0",
      "--accent": "#2563eb",
      "--accent-soft": "rgba(37, 99, 235, 0.12)",
      "--danger": "#dc2626",
      "--section-mix": "#1d4ed8",
      "--section-premix": "#be185d",
      "--table-stripe": "#f8fafc",
      "--button-primary-bg": "#2563eb",
      "--button-primary-bg-hover": "#1d4ed8",
      "--button-primary-border": "#1f58d0",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#eaf2ff",
      "--button-selected-border": "#6c9af5",
      "--button-selected-text": "#174ea6",
      "--button-positive-bg": "#ecfdf3",
      "--button-positive-border": "#86d5a5",
      "--button-positive-text": "#166534"
    }
  },
  "light-frost": {
    id: "light-frost",
    mode: "light",
    tokens: {
      "--bg": "#eef4fb",
      "--card": "#f9fcff",
      "--text": "#17233a",
      "--muted": "#53647d",
      "--border": "#c7d5e7",
      "--accent": "#1d4ed8",
      "--accent-soft": "rgba(29, 78, 216, 0.13)",
      "--danger": "#c81e3a",
      "--section-mix": "#1d4ed8",
      "--section-premix": "#be185d",
      "--table-stripe": "#f1f6fc",
      "--button-primary-bg": "#1d4ed8",
      "--button-primary-bg-hover": "#1e40af",
      "--button-primary-border": "#1e40af",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#dbeafe",
      "--button-selected-border": "#60a5fa",
      "--button-selected-text": "#1e3a8a",
      "--button-positive-bg": "#e7f8ef",
      "--button-positive-border": "#70c99a",
      "--button-positive-text": "#14532d"
    }
  },
  "light-sky": {
    id: "light-sky",
    mode: "light",
    tokens: {
      "--bg": "#eef7ff",
      "--card": "#fbfdff",
      "--text": "#152c43",
      "--muted": "#536b82",
      "--border": "#c8dceb",
      "--accent": "#0369a1",
      "--accent-soft": "rgba(3, 105, 161, 0.13)",
      "--danger": "#c81e3a",
      "--section-mix": "#1d4ed8",
      "--section-premix": "#be185d",
      "--table-stripe": "#f3f9fe",
      "--button-primary-bg": "#0369a1",
      "--button-primary-bg-hover": "#075985",
      "--button-primary-border": "#075985",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#d9effc",
      "--button-selected-border": "#57a9d2",
      "--button-selected-text": "#075985",
      "--button-positive-bg": "#e7f8ef",
      "--button-positive-border": "#70c99a",
      "--button-positive-text": "#14532d"
    }
  },
  "light-lavender": {
    id: "light-lavender",
    mode: "light",
    tokens: {
      "--bg": "#f5f2fb",
      "--card": "#fdfcff",
      "--text": "#2c2540",
      "--muted": "#685f79",
      "--border": "#ddd5ec",
      "--accent": "#6d28d9",
      "--accent-soft": "rgba(109, 40, 217, 0.13)",
      "--danger": "#c81e3a",
      "--section-mix": "#1d4ed8",
      "--section-premix": "#be185d",
      "--table-stripe": "#f8f5fc",
      "--button-primary-bg": "#6d28d9",
      "--button-primary-bg-hover": "#5b21b6",
      "--button-primary-border": "#5b21b6",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#ede4fb",
      "--button-selected-border": "#a78bda",
      "--button-selected-text": "#5b21b6",
      "--button-positive-bg": "#e7f8ef",
      "--button-positive-border": "#70c99a",
      "--button-positive-text": "#14532d"
    }
  },
  "light-rose": {
    id: "light-rose",
    mode: "light",
    tokens: {
      "--bg": "#fbf2f6",
      "--card": "#fffafd",
      "--text": "#3a2530",
      "--muted": "#755e69",
      "--border": "#ead4dd",
      "--accent": "#be185d",
      "--accent-soft": "rgba(190, 24, 93, 0.13)",
      "--danger": "#c81e3a",
      "--section-mix": "#1d4ed8",
      "--section-premix": "#be185d",
      "--table-stripe": "#fcf5f8",
      "--button-primary-bg": "#be185d",
      "--button-primary-bg-hover": "#9d174d",
      "--button-primary-border": "#9d174d",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#f8ddea",
      "--button-selected-border": "#d67aa2",
      "--button-selected-text": "#9d174d",
      "--button-positive-bg": "#e7f8ef",
      "--button-positive-border": "#70c99a",
      "--button-positive-text": "#14532d"
    }
  },
  dark: {
    id: "dark",
    mode: "dark",
    tokens: {
      "--bg": "#0b1220",
      "--card": "#111827",
      "--text": "#e2e8f0",
      "--muted": "#94a3b8",
      "--border": "#1f2937",
      "--accent": "#60a5fa",
      "--accent-soft": "rgba(96, 165, 250, 0.18)",
      "--danger": "#f87171",
      "--section-mix": "#93c5fd",
      "--section-premix": "#f9a8d4",
      "--table-stripe": "#0f172a",
      "--button-primary-bg": "#2563eb",
      "--button-primary-bg-hover": "#1d4ed8",
      "--button-primary-border": "#3b73df",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#172a48",
      "--button-selected-border": "#527fbd",
      "--button-selected-text": "#dbeafe",
      "--button-positive-bg": "#102c22",
      "--button-positive-border": "#3e8e68",
      "--button-positive-text": "#a7f3d0"
    }
  },
  "dark-midnight": {
    id: "dark-midnight",
    mode: "dark",
    tokens: {
      "--bg": "#101625",
      "--card": "#172033",
      "--text": "#e8edfa",
      "--muted": "#a7b2c8",
      "--border": "#2b3853",
      "--accent": "#818cf8",
      "--accent-soft": "rgba(129, 140, 248, 0.17)",
      "--danger": "#fb7185",
      "--section-mix": "#93c5fd",
      "--section-premix": "#f9a8d4",
      "--table-stripe": "#131b2c",
      "--button-primary-bg": "#4f46e5",
      "--button-primary-bg-hover": "#4338ca",
      "--button-primary-border": "#6979d8",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#242d54",
      "--button-selected-border": "#6979cc",
      "--button-selected-text": "#e0e7ff",
      "--button-positive-bg": "#14352d",
      "--button-positive-border": "#438d73",
      "--button-positive-text": "#b7f7dc"
    }
  },
  "dark-graphite": {
    id: "dark-graphite",
    mode: "dark",
    tokens: {
      "--bg": "#171c24",
      "--card": "#212833",
      "--text": "#edf1f7",
      "--muted": "#aeb8c7",
      "--border": "#374151",
      "--accent": "#73a7f7",
      "--accent-soft": "rgba(115, 167, 247, 0.16)",
      "--danger": "#fb7185",
      "--section-mix": "#93c5fd",
      "--section-premix": "#f9a8d4",
      "--table-stripe": "#1b222c",
      "--button-primary-bg": "#315fbd",
      "--button-primary-bg-hover": "#274d9b",
      "--button-primary-border": "#4d78ce",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#29364a",
      "--button-selected-border": "#6484b6",
      "--button-selected-text": "#dbeafe",
      "--button-positive-bg": "#14352d",
      "--button-positive-border": "#438d73",
      "--button-positive-text": "#b7f7dc"
    }
  },
  "dark-violet": {
    id: "dark-violet",
    mode: "dark",
    tokens: {
      "--bg": "#191526",
      "--card": "#251e37",
      "--text": "#f0ebfa",
      "--muted": "#b9aecb",
      "--border": "#423653",
      "--accent": "#a78bfa",
      "--accent-soft": "rgba(167, 139, 250, 0.17)",
      "--danger": "#fb7185",
      "--section-mix": "#93c5fd",
      "--section-premix": "#f9a8d4",
      "--table-stripe": "#201a30",
      "--button-primary-bg": "#6d28d9",
      "--button-primary-bg-hover": "#5b21b6",
      "--button-primary-border": "#8754dc",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#35274f",
      "--button-selected-border": "#8568ad",
      "--button-selected-text": "#ede9fe",
      "--button-positive-bg": "#14352d",
      "--button-positive-border": "#438d73",
      "--button-positive-text": "#b7f7dc"
    }
  },
  "dark-steel": {
    id: "dark-steel",
    mode: "dark",
    tokens: {
      "--bg": "#141c23",
      "--card": "#1d2932",
      "--text": "#e8f0f4",
      "--muted": "#a6b6c0",
      "--border": "#354752",
      "--accent": "#7dd3fc",
      "--accent-soft": "rgba(125, 211, 252, 0.16)",
      "--danger": "#fb7185",
      "--section-mix": "#93c5fd",
      "--section-premix": "#f9a8d4",
      "--table-stripe": "#19242c",
      "--button-primary-bg": "#0e7490",
      "--button-primary-bg-hover": "#155e75",
      "--button-primary-border": "#338ca2",
      "--button-primary-text": "#ffffff",
      "--button-selected-bg": "#233d49",
      "--button-selected-border": "#5b93a6",
      "--button-selected-text": "#e0f2fe",
      "--button-positive-bg": "#14352d",
      "--button-positive-border": "#438d73",
      "--button-positive-text": "#b7f7dc"
    }
  }
};

const uiThemePreferenceSet = new Set<string>(UI_THEME_PREFERENCES);

export const isUiThemePreference = (value: unknown): value is UiThemePreference =>
  typeof value === "string" && uiThemePreferenceSet.has(value);

export const normalizeUiThemePreference = (value: unknown): UiThemePreference =>
  isUiThemePreference(value) ? value : "system";

export const resolveUiThemePaletteId = (
  preferenceRaw: unknown,
  systemPrefersDark: boolean
): UiThemePaletteId => {
  const preference = normalizeUiThemePreference(preferenceRaw);
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
};

export const resolveUiThemePalette = (
  preferenceRaw: unknown,
  systemPrefersDark: boolean
): UiThemePaletteDefinition => UI_THEME_PALETTES[resolveUiThemePaletteId(preferenceRaw, systemPrefersDark)];
