import { deferredComponent } from "../components/DeferredView";

export const DeferredManufacturerPanel = deferredComponent(() =>
  import("./administration/ManufacturerPanel").then((module) => module.ManufacturerPanel)
);

export const DeferredCategoryPanel = deferredComponent(() =>
  import("./administration/CategoryPanel").then((module) => module.CategoryPanel)
);

export const DeferredManualPage = deferredComponent(() =>
  import("./manual/ManualPage").then((module) => module.ManualPage)
);

export const DeferredExchangePanel = deferredComponent(() =>
  import("./exchange/ExchangePanel").then((module) => module.ExchangePanel)
);
export const DeferredBaseMixPanel = deferredComponent(() =>
  import("./base-mix/BaseMixPanel").then((module) => module.BaseMixPanel)
);
export const DeferredIngredientEditor = deferredComponent(() =>
  import("./ingredients/IngredientEditor").then((module) => module.IngredientEditor)
);
export const DeferredStatisticsPage = deferredComponent(() =>
  import("./statistics/StatisticsPage").then((module) => module.StatisticsPage)
);
export const DeferredAtfUsagePanel = deferredComponent(() =>
  import("./atf-usage/IngredientCurvePanel").then((module) => module.IngredientCurvePanel)
);

export const DeferredAromaMapPage = deferredComponent(() =>
  import("./aroma-map/AromaMapPage").then((module) => module.AromaMapPage)
);
export const DeferredAromaMapDetails = deferredComponent(() =>
  import("./aroma-map/AromaMapDetails").then((module) => module.AromaMapDetails)
);
export const DeferredAromaMapExclusions = deferredComponent(() =>
  import("./aroma-map/AromaMapExclusions").then((module) => module.AromaMapExclusions)
);
export const DeferredAromaMapCombination = deferredComponent(() =>
  import("./aroma-map/AromaMapCombination").then((module) => module.AromaMapCombination)
);
export const DeferredAromaMapCategories = deferredComponent(() =>
  import("./aroma-map/AromaMapCategories").then((module) => module.AromaMapCategories)
);

export const DeferredLabelsPage = deferredComponent(() =>
  import("./labels/LabelsPage").then((module) => module.LabelsPage)
);

export const DeferredLibraryPage = deferredComponent(() =>
  import("./calculator/LibraryPage").then((module) => module.LibraryPage)
);

export const DeferredShoppingPage = deferredComponent(() =>
  import("./shopping/ShoppingPage").then((module) => module.ShoppingPage)
);

export const DeferredIngredientsPage = deferredComponent(() =>
  import("./ingredients/IngredientsPage").then((module) => module.IngredientsPage)
);

export const DeferredStoragePanel = deferredComponent(() =>
  import("./storage/StoragePanel").then((module) => module.StoragePanel)
);

export const DeferredImportTemplatesSettings = deferredComponent(() =>
  import("./import-templates/ImportTemplatesSettings").then((module) => module.ImportTemplatesSettings)
);

export const DeferredColorsSettings = deferredComponent(() =>
  import("./colors/ColorsSettings").then((module) => module.ColorsSettings)
);

export const DeferredDefaultsSettings = deferredComponent(() =>
  import("./calculator/DefaultsSettings").then((module) => module.DefaultsSettings)
);

export const DeferredDatabaseSettings = deferredComponent(() =>
  import("./DatabaseSettings").then((module) => module.DatabaseSettings)
);

export const DeferredInfoSettings = deferredComponent(() =>
  import("./settings/InfoSettings").then((module) => module.InfoSettings)
);

export const DeferredLiquidDetailsPanel = deferredComponent(() =>
  import("./liquids/LiquidDetailsPanel").then((module) => module.LiquidDetailsPanel)
);

export const DeferredPremixMixPanel = deferredComponent(() =>
  import("./premix/PremixMixPanel").then((module) => module.PremixMixPanel)
);

export const DeferredIntakePanel = deferredComponent(() =>
  import("./shopping-intake/IntakePanel").then((module) => module.IntakePanel)
);

export const DeferredMetadataPanel = deferredComponent(() =>
  import("./metadata/MetadataPanel").then((module) => module.MetadataPanel)
);

export const DeferredShoppingDetailsPanel = deferredComponent(() =>
  import("./shopping/ShoppingDetailsPanel").then((module) => module.ShoppingDetailsPanel)
);

export const DeferredShoppingMissingPanel = deferredComponent(() =>
  import("./shopping/ShoppingMissingPanel").then((module) => module.ShoppingMissingPanel)
);

export const DeferredProductionPanel = deferredComponent(() =>
  import("./production/ProductionPanel").then((module) => module.ProductionPanel)
);

export const DeferredPackagePanel = deferredComponent(() =>
  import("./packages/PackagePanel").then((module) => module.PackagePanel)
);

export const DeferredCatalogPanel = deferredComponent(() =>
  import("./catalog/CatalogPanel").then((module) => module.CatalogPanel)
);

export const DeferredRecipeDetails = deferredComponent(() =>
  import("./calculator/RecipeDetails").then((module) => module.RecipeDetails)
);

export const DeferredStatisticsFilters = deferredComponent(() =>
  import("./statistics/StatisticsFilters").then((module) => module.StatisticsFilters)
);

export const DeferredDiagnosticsSettings = deferredComponent(() =>
  import("./diagnostics/DiagnosticsSettings").then((module) => module.DiagnosticsSettings)
);

export const DeferredFeatureSettings = deferredComponent(() =>
  import("./features/FeatureSettings").then((module) => module.FeatureSettings)
);

export const DeferredNetworkSettings = deferredComponent(() =>
  import("./network/NetworkSettings").then((module) => module.NetworkSettings)
);
export const DeferredTranslationSettings = deferredComponent(() =>
  import("./translations/TranslationSettings").then((module) => module.TranslationSettings)
);
