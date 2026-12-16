import { createMemo, Show } from "solid-js";
import type { ExchangePreview } from "../../../shared/application/exchange-contract";
import type { LabelKey, Language } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { exchangeText } from "./text";

type Flavor = NonNullable<ExchangePreview["recipeFlavors"]>[number];
export function RecipeImportFlavors(props: {
  rows: Flavor[];
  selected: Set<string>;
  onSelection: (selected: Set<string>) => void;
  stash: boolean;
  wishlist: boolean;
  onStash: (enabled: boolean) => void;
  onWishlist: (enabled: boolean) => void;
  language: Language;
  text: (key: LabelKey) => string;
  disabled: boolean;
}) {
  const text = (key: Parameters<ReturnType<typeof exchangeText>>[0], values = {}) =>
    exchangeText(props.language)(key, values);
  const columns = createMemo<TableColumn<Flavor>[]>(() => [
    {
      id: "name",
      label: text("flavors"),
      weight: 100,
      value: (row) => [row.manufacturer, row.name].filter(Boolean).join(" - ")
    }
  ]);
  return (
    <section class="exchange-flavors" data-recipe-flavors inert={props.disabled}>
      <h3>{text("recipeFlavorCount", { count: props.rows.length })}</h3>
      <Show when={props.rows.length} fallback={<p>{text("noRecipeFlavors")}</p>}>
        <DataTable
          rows={props.rows}
          columns={columns()}
          rowId={(row) => row.id}
          language={props.language}
          text={props.text}
          label={text("flavors")}
          selection={props.selected}
          onSelection={props.onSelection}
        />
        <div class="exchange-flavors-options">
          <label class="check-field">
            <input
              name="import-flavors-stash"
              type="checkbox"
              role="switch"
              checked={props.stash}
              disabled={props.disabled}
              onChange={(event) => props.onStash(event.currentTarget.checked)}
            />
            <span>{text("addSelectedStash")}</span>
          </label>
          <label class="check-field">
            <input
              name="import-flavors-wishlist"
              type="checkbox"
              role="switch"
              checked={props.wishlist}
              disabled={props.disabled}
              onChange={(event) => props.onWishlist(event.currentTarget.checked)}
            />
            <span>{text("addSelectedWishlist")}</span>
          </label>
        </div>
      </Show>
    </section>
  );
}
