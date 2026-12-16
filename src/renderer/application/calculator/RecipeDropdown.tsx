import { createEffect, createSignal, createUniqueId, Show } from "solid-js";
import type { RecipeRow } from "../../../shared/types";
import { Icon } from "../../components/Icon";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import type { WorkflowText } from "../text";
import { RecipePicker } from "./RecipePicker";

type RecipeDropdownProps = {
  rows: readonly RecipeRow[];
  selectedId: string | undefined;
  language: string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  disabled: boolean;
  loading?: boolean;
  onOpen?: () => void;
  onSelect: (id: string) => void;
};

export function RecipeDropdown(props: RecipeDropdownProps) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const show = () => {
    setOpen(true);
    props.onOpen?.();
  };
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (props.disabled) close();
  });
  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="icon-button"
        data-recipe-picker-open
        title={props.workflow("ui.actions.searchRecipe")}
        aria-label={props.workflow("ui.actions.searchRecipe")}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        disabled={props.disabled}
        onClick={() => (open() ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !props.disabled) {
            event.preventDefault();
            show();
          }
        }}
      >
        <Icon name="search" />
      </button>
      <Show when={open()}>
        <AnchoredMenu
          id={id}
          label={props.workflow("ui.actions.searchRecipe")}
          class="recipe-dropdown-menu"
          trigger={trigger}
          anchor={trigger.parentElement ?? trigger}
          matchWidth
          minWidth={0}
          mount={props.mount}
          align="right"
          optionSelector=".recipe-picker-option:not(:disabled)"
          onClose={close}
        >
          <RecipePicker
            rows={props.rows}
            selectedId={props.selectedId}
            language={props.language}
            workflow={props.workflow}
            disabled={props.disabled}
            loading={props.loading}
            onSelect={(id) => {
              close(true);
              props.onSelect(id);
            }}
          />
        </AnchoredMenu>
      </Show>
    </>
  );
}
