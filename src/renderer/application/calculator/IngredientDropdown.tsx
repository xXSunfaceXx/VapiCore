import { createEffect, createMemo, createSignal, createUniqueId, on, Show } from "solid-js";
import type { CatalogRow } from "../../../shared/application/catalog-contract";
import type { PlannedFlavor } from "../../../shared/application/planned-flavor";
import type { IngredientRow } from "../../../shared/types";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import { Icon } from "../../components/Icon";
import type { LabelKey, Language } from "../../labels";
import type { CatalogStore } from "../catalog/store";
import type { WorkflowText } from "../text";
import { IngredientPicker } from "./IngredientPicker";
import {
  nicotineStrengthLabel,
  type IngredientChoice,
  type IngredientSelectionMode,
  type IngredientSelectionTarget
} from "./ingredient-selection";
import { ingredientLabel } from "./manufacturer";
import { formatDecimal } from "../../format-number";

export function IngredientDropdown<Row extends IngredientChoice>(props: {
  rows: readonly Row[];
  target: IngredientSelectionTarget | undefined;
  allowedKinds?: readonly IngredientRow["kind"][];
  mode?: IngredientSelectionMode;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  disabled: boolean;
  invalid: boolean;
  onSelect: (ingredient: Row | null) => void;
  catalog?: CatalogStore;
  highlightOwned?: boolean;
  onCatalogSelect?: (flavor: CatalogRow) => void;
  planned?: PlannedFlavor;
  onAddPlanned?: () => void;
  addingPlanned?: boolean;
  showStock?: boolean;
  showNicotineStrength?: boolean;
  allowUnknownManufacturer?: boolean;
  label?: string;
  menuMinWidth?: number;
  preferAbove?: boolean;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const disabled = () => props.disabled || !props.target;
  const targetIdentity = createMemo(() =>
    JSON.stringify([props.target?.id, props.target?.kind, props.target?.base])
  );
  const ingredient = createMemo(() => props.rows.find((row) => row.id === props.target?.ingredientId));
  const name = () => {
    const selected = props.planned ?? ingredient();
    return selected
      ? ingredientLabel(selected)
      : props.target?.name || props.workflow("ui.actions.selectIngredient");
  };
  const stock = () =>
    props.planned
      ? props.workflow("calculatorFromCatalog")
      : ingredient() && props.showStock !== false
        ? `${formatDecimal(ingredient()?.stock_ml ?? 0, props.language)} ml`
        : "";
  const strength = () =>
    !props.planned && props.showNicotineStrength && nicotineStrengthLabel(ingredient(), props.language);
  const label = () => name() + (stock() ? ` · ${stock()}` : "") + (strength() ? ` · ${strength()}` : "");
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus && trigger.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (disabled()) close();
  });
  createEffect(on(targetIdentity, () => close(), { defer: true }));
  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="calculator-picker"
        classList={{ "has-planned-flavor": Boolean(props.planned) }}
        title={label()}
        aria-label={props.label}
        aria-invalid={props.invalid}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        disabled={disabled()}
        onClick={() => setOpen(!open())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !disabled()) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span class="calculator-picker-value">
          <span class="calculator-picker-name">{name()}</span>
          <Show when={stock()}>
            {(value) => <span class="calculator-picker-stock">{" · " + value()}</span>}
          </Show>
          <Show when={strength()}>
            {(value) => <small class="ingredient-picker-strength">{" · " + value()}</small>}
          </Show>
        </span>
        <Icon name="search" />
      </button>
      <Show when={props.planned && props.onAddPlanned}>
        <button
          type="button"
          class="calculator-add-shopping"
          title={props.workflow("calculatorAddShopping")}
          aria-label={props.workflow("calculatorAddShopping")}
          disabled={disabled() || props.addingPlanned}
          onClick={() => {
            if (!disabled() && !props.addingPlanned && props.planned) props.onAddPlanned?.();
          }}
        >
          +
        </button>
      </Show>
      <Show when={open()}>
        <AnchoredMenu
          id={id}
          label={props.label ?? props.workflow("ui.actions.selectIngredient")}
          class="ingredient-dropdown-menu"
          trigger={trigger}
          mount={props.mount}
          matchWidth
          minWidth={props.menuMinWidth}
          preferAbove={props.preferAbove !== false}
          optionSelector=".ingredient-picker-option:not(:disabled)"
          onClose={close}
        >
          <IngredientPicker
            rows={props.rows}
            target={props.target}
            mode={props.mode}
            allowedKinds={props.allowedKinds}
            language={props.language}
            text={props.text}
            workflow={props.workflow}
            disabled={disabled()}
            showStock={props.showStock}
            showNicotineStrength={props.showNicotineStrength}
            allowUnknownManufacturer={props.allowUnknownManufacturer}
            catalog={props.catalog}
            highlightOwned={props.highlightOwned}
            plannedFlavorId={props.planned?.flavorId}
            onCatalogSelect={
              props.onCatalogSelect &&
              ((row) => {
                if (!open() || disabled()) return;
                props.onCatalogSelect?.(row);
                close(true);
              })
            }
            onSelect={(ingredient) => {
              if (disabled()) return;
              props.onSelect(ingredient);
              close(true);
            }}
          />
        </AnchoredMenu>
      </Show>
    </>
  );
}
