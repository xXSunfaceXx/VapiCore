import type { CategoryRecord } from "../../shared/category-catalog";
import type { Language } from "../labels";
import { workflowText, type WorkflowKey } from "./text";

export function categoryLabel(category: CategoryRecord, language: Language): string {
  return category.builtIn && !category.customLabel
    ? workflowText(language)(("ui.categoryLabels." + category.id) as WorkflowKey) || category.label
    : category.label;
}
