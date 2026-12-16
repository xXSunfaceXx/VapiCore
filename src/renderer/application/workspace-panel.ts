import type { IngredientRow, RecipeDetail } from "../../shared/types";
import type { PackageSelection } from "../../shared/application/packages-contract";
import type { MetadataSelection, MetadataAction } from "../../shared/application/metadata-contract";
import type { SettingsDrawerPage } from "../settings-navigation";
import type { ExchangeTarget } from "./exchange/ExchangePanel";
import type { ProductionSource } from "./production/store";

export type WorkspacePanel =
  | { kind: "calculator-notes" }
  | { kind: "statistics-filters" }
  | { kind: "aroma-map-details" }
  | { kind: "aroma-map-exclusions" }
  | { kind: "aroma-map-combination" }
  | { kind: "aroma-map-categories" }
  | { kind: "exchange"; target: ExchangeTarget }
  | { kind: "shopping-details"; id: string }
  | { kind: "shopping-missing" }
  | { kind: "liquid-details"; id: string }
  | { kind: "atf-usage"; id: string }
  | { kind: "shopping-intake"; ids: string[] }
  | { kind: "catalog" }
  | { kind: "packages"; selection: PackageSelection }
  | { kind: "metadata"; selection: MetadataSelection; action: MetadataAction }
  | { kind: "ingredient"; row: IngredientRow; editing: boolean }
  | { kind: "settings-list"; page: SettingsDrawerPage }
  | { kind: "production"; source: ProductionSource }
  | { kind: "premix-mix"; id: string }
  | { kind: "details"; recipe?: RecipeDetail };
