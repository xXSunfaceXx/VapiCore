import type { CategoryRecord } from "../../../shared/category-catalog";
import { CategoryOptions } from "../../components/CategoryOptions";
import { messages, type Language } from "../../labels";
import { categoryLabel } from "../categories";
import type { AromaMapStore } from "./store";
import type { AromaMapText } from "./text";
import "./aroma-map.css";

export function AromaMapCategories(props: {
  store: AromaMapStore;
  categories: readonly CategoryRecord[];
  language: Language;
  text: AromaMapText;
  disabled: boolean;
}) {
  return (
    <div class="aroma-map-categories">
      <section class="aroma-map-category-section" data-aroma-category-filter="recipe">
        <h3>{props.text("recipeCategories")}</h3>
        <div class="category-select-options" role="group" aria-label={props.text("recipeCategories")}>
          <CategoryOptions
            categories={props.categories}
            selected={props.store.selection().recipeCategories}
            emptyLabel={messages[props.language].empty}
            categoryLabel={(category) => categoryLabel(category, props.language)}
            disabled={props.disabled}
            onChange={(recipeCategories) => props.store.change({ recipeCategories })}
          />
        </div>
      </section>
      <section class="aroma-map-category-section" data-aroma-category-filter="aroma">
        <h3>{props.text("categories")}</h3>
        <div class="category-select-options" role="group" aria-label={props.text("categories")}>
          <CategoryOptions
            categories={props.categories}
            selected={props.store.selection().categories}
            emptyLabel={messages[props.language].empty}
            categoryLabel={(category) => categoryLabel(category, props.language)}
            disabled={props.disabled}
            onChange={(categories) => props.store.change({ categories })}
          />
        </div>
        <label class="aroma-map-partners" title={props.text("categoryPartnersHint")}>
          <input
            type="checkbox"
            role="switch"
            checked={props.store.selection().partners}
            disabled={props.disabled || props.store.selection().categories.length === 0}
            onChange={(event) => props.store.change({ partners: event.currentTarget.checked })}
          />
          <span>{props.text("categoryPartners")}</span>
        </label>
      </section>
    </div>
  );
}
