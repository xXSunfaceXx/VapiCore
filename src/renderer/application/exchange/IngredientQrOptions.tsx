import { For } from "solid-js";
import { ingredientQrFields, type IngredientQrField } from "../../../shared/application/ingredient-qr";
import { importTemplateHeaderKey } from "../../../shared/application/import-template";
import type { Language } from "../../labels";
import { importTemplateText } from "../import-templates/text";
import { recipeQrText } from "./text";

export function IngredientQrOptions(props: {
  available: readonly IngredientQrField[];
  selected: readonly IngredientQrField[];
  language: Language;
  disabled: boolean;
  onChange: (fields: IngredientQrField[]) => void;
}) {
  return (
    <div
      class="ingredient-qr-options"
      data-qr-fields
      role="group"
      aria-label={recipeQrText(props.language)("extraFields")}
    >
      <For each={ingredientQrFields}>
        {(field) => (
          <label class="check-field">
            <input
              type="checkbox"
              role="switch"
              data-qr-field={field}
              checked={props.available.includes(field) && props.selected.includes(field)}
              disabled={props.disabled || !props.available.includes(field)}
              onChange={(event) => {
                const enabled = event.currentTarget.checked;
                props.onChange(
                  props.available.filter((key) => (key === field ? enabled : props.selected.includes(key)))
                );
              }}
            />
            <span>{importTemplateText(props.language)(importTemplateHeaderKey(field))}</span>
          </label>
        )}
      </For>
    </div>
  );
}
