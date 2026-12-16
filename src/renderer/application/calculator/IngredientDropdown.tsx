import { createEffect, createMemo, createSignal, createUniqueId, on, Show } from "solid-js";
import type { IngredientRow } from "../../../shared/types";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import { Icon } from "../../components/Icon";
import type { LabelKey, Language } from "../../labels";
import type { WorkflowText } from "../text";
import { IngredientPicker } from "./IngredientPicker";
import {
  nicotineStrengthLabel,
  type IngredientChoice,
  type IngredientSelectionMode,
  type IngredientSelectionTarget
} from "./ingredient-selection";
import { normalizeManufacturerLabel } from "./manufacturer";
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
    const selected = ingredient();
    return selected
      ? `${selected.manufacturer ? normalizeManufacturerLabel(selected.manufacturer) + " - " : ""}${selected.name}`
      : props.target?.name || props.workflow("ui.actions.selectIngredient");
  };
  const stock = () => ` · ${formatDecimal(ingredient()?.stock_ml ?? 0, props.language)} ml`;
  const strength = () => props.showNicotineStrength && nicotineStrengthLabel(ingredient(), props.language);
  const label = () =>
    name() +
    (ingredient() && props.showStock !== false ? stock() : "") +
    (strength() ? ` · ${strength()}` : "");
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
          <Show when={ingredient() && props.showStock !== false}>
            <span class="calculator-picker-stock">{stock()}</span>
          </Show>
          <Show when={strength()}>
            {(value) => <small class="ingredient-picker-strength">{" · " + value()}</small>}
          </Show>
        </span>
        <Icon name="search" />
      </button>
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
