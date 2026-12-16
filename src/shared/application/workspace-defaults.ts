import { DEFAULT_UI_THEME } from "../ui-theme";
import { DEFAULT_MASS_ROUNDING, DEFAULT_MASS_UNIT } from "../constants";
import type { WorkspacePreferences } from "./workspace-contract";

const blankLayout = () => ({
  order: [],
  hidden: [],
  weights: {},
  sort: null
});
export const newLayouts = () => ({
  calculator: blankLayout(),
  recipes: { ...blankLayout(), hidden: ["type"] },
  premixes: { ...blankLayout(), hidden: ["type"] },
  liquids: blankLayout()
});

export const defaultWorkspacePreferences = (): WorkspacePreferences => ({
  massUnit: DEFAULT_MASS_UNIT,
  massRounding: DEFAULT_MASS_ROUNDING,
  uiScale: { auto: true, factor: 1 },
  tableLayouts: newLayouts(),
  language: "de",
  theme: DEFAULT_UI_THEME,
  density: "small",
  ingredientLayout: {
    order: [],
    hidden: [
      "nic",
      "singlePct",
      "recommendedPct",
      "maxPct",
      "atfAverage",
      "atfRecommended",
      "pgvg",
      "density",
      "price",
      "url"
    ],
    weights: {},
    sort: { id: "name", direction: 1 }
  },
  ingredientPageSize: 50
});
