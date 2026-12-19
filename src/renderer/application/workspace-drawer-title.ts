import type { Language, LabelKey } from "../labels";
import type { AromaMapText } from "./aroma-map/text";
import { atfUsageText } from "./atf-usage/text";
import { exchangeText } from "./exchange/common-text";
import { metadataTitles } from "./metadata/model";
import { statisticsText } from "./statistics/text";
import type { WorkflowText } from "./text";
import type { WorkspacePanel } from "./workspace-panel";

export function workspaceDrawerTitle(
  panel: WorkspacePanel,
  options: {
    language: Language;
    text: (key: LabelKey) => string;
    workflow: WorkflowText;
    mapText: AromaMapText;
    liquidHtmlMode: boolean;
    packageManagementEnabled: boolean;
  }
): string {
  const { language, text, workflow, mapText } = options;
  switch (panel.kind) {
    case "calculator-notes":
      return workflow("noteHtmlTitle");
    case "liquid-details":
      return workflow(options.liquidHtmlMode ? "noteHtmlTitle" : "ui.liquids.details");
    case "aroma-map-categories":
      return mapText("categoryFilters");
    case "aroma-map-combination":
      return mapText("combination");
    case "aroma-map-exclusions":
      return mapText("exclusions");
    case "aroma-map-details":
      return mapText("details");
    case "shopping-missing":
      return workflow("status.shoppingMissingDialogTitle");
    case "statistics-filters": {
      const stats = statisticsText(language);
      return stats("period") + " / " + stats("lines");
    }
    case "exchange": {
      const exchange = exchangeText(language);
      if (panel.target.mode === "import") return exchange("importTitle");
      return exchange(
        panel.target.group === "ingredients"
          ? "ui.exportDialog.ingredientsTitle"
          : "ui.exportDialog.recipesTitle"
      );
    }
    case "shopping-details":
      return workflow("ui.actions.edit");
    case "atf-usage":
      return atfUsageText(language)("title");
    case "shopping-intake":
      return workflow(
        options.packageManagementEnabled ? "ui.packages.managerTitle" : "ui.shopping.restockWindowTitle"
      );
    case "catalog":
      return text("catalogue");
    case "packages":
      return workflow("ui.packages.managerTitle");
    case "production":
      return workflow(
        panel.source.kind === "recipe" ? "ui.liquids.create" : "ui.recipePackages.destinationTitle"
      );
    case "premix-mix":
      return workflow("ui.actions.mixFromStock");
    case "metadata":
      return workflow(metadataTitles[panel.action], { count: panel.selection.ids.length });
    case "details":
      return text("details");
    case "settings-list":
      return text(panel.page);
    case "ingredient":
      if (!panel.editing) return text("ingredientDetails");
      return text(panel.row.row_revision !== undefined ? "ingredientEdit" : "ingredientAdd");
  }
}
