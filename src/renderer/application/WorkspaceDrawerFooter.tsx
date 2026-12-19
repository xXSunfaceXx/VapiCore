import { Show } from "solid-js";
import { Icon } from "../components/Icon";
import { SaveButton } from "../components/SaveButton";
import type { Language, LabelKey } from "../labels";
import { exchangeText } from "./exchange/common-text";
import type { WorkflowText } from "./text";
import type { WorkspacePanel } from "./workspace-panel";

function recipeToOpen(panel: WorkspacePanel) {
  if (panel.kind === "details" && panel.recipe?.recipe.is_premix === 0) return panel.recipe.recipe.id;
}

export function hasDrawerFooter(panel: WorkspacePanel, intakePackages: boolean) {
  switch (panel.kind) {
    case "details":
      return Boolean(recipeToOpen(panel));
    case "shopping-intake":
      return !intakePackages;
    case "shopping-missing":
    case "exchange":
    case "shopping-details":
    case "liquid-details":
    case "metadata":
    case "ingredient":
    case "premix-mix":
    case "production":
      return true;
    default:
      return false;
  }
}

export function WorkspaceDrawerFooter(props: {
  panel: WorkspacePanel;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onClose: () => void;
  onOpenRecipe: (id: string) => void;
  onEdit: (panel: Extract<WorkspacePanel, { kind: "ingredient" }>) => void;
  navigationBlocked: boolean;
  critical: boolean;
  shoppingMissingReady: boolean;
  exchangeReady: boolean;
  shoppingDetailsReady: boolean;
  liquidReady: boolean;
  intakePackages: boolean;
  intakeReady: boolean;
  metadataReady: boolean;
  mixReady: boolean;
}) {
  const exchangeMode = () => props.panel.kind === "exchange" && props.panel.target.mode;
  const cancel = () => (
    <button type="button" disabled={props.critical} onClick={props.onClose}>
      {props.workflow("ui.actions.cancel")}
    </button>
  );
  return (
    <>
      <Show when={recipeToOpen(props.panel)}>
        {(recipeId) => (
          <button
            type="button"
            data-open-recipe-calculator
            disabled={props.navigationBlocked}
            onClick={() => props.onOpenRecipe(recipeId())}
          >
            {props.workflow("ui.actions.openInCalculator")}
          </button>
        )}
      </Show>
      <Show when={props.panel.kind === "shopping-missing"}>
        {cancel()}
        <button
          type="submit"
          form="shopping-missing"
          disabled={props.critical || !props.shoppingMissingReady}
        >
          {props.workflow("ui.actions.apply")}
        </button>
      </Show>
      <Show when={props.panel.kind === "exchange"}>
        <div class="metadata-footer-actions">
          <button
            type="submit"
            form="exchange-editor"
            data-exchange-commit={exchangeMode() === "import" ? "" : undefined}
            data-exchange-export={exchangeMode() === "export" ? "" : undefined}
            disabled={props.critical || !props.exchangeReady}
          >
            <Icon name={exchangeMode() === "import" ? "import" : "export"} />
            {exchangeText(props.language)(exchangeMode() === "import" ? "commit" : "export")}
          </button>
        </div>
      </Show>
      <Show when={props.panel.kind === "shopping-details"}>
        <div class="metadata-footer-actions">
          {cancel()}
          <SaveButton
            type="submit"
            form="shopping-details-editor"
            disabled={props.critical || !props.shoppingDetailsReady}
          >
            {props.text("save")}
          </SaveButton>
        </div>
      </Show>
      <Show when={props.panel.kind === "liquid-details"}>
        <div class="metadata-footer-actions">
          {cancel()}
          <SaveButton
            type="submit"
            form="liquid-details-editor"
            disabled={props.critical || !props.liquidReady}
          >
            {props.text("save")}
          </SaveButton>
        </div>
      </Show>
      <Show when={props.panel.kind === "shopping-intake" && !props.intakePackages}>
        <div class="metadata-footer-actions">
          {cancel()}
          <button type="submit" form="shopping-intake" disabled={props.critical || !props.intakeReady}>
            {props.workflow("ui.shopping.applyRestock")}
          </button>
        </div>
      </Show>
      <Show when={props.panel.kind === "metadata"}>
        <div class="metadata-footer-actions">
          {cancel()}
          <button type="submit" form="metadata-editor" disabled={props.critical || !props.metadataReady}>
            {props.workflow("ui.actions.apply")}
          </button>
        </div>
      </Show>
      <Show when={props.panel.kind === "production"}>
        <SaveButton type="submit" form="recipe-production" disabled={props.critical || !props.mixReady}>
          {props.panel.kind === "production" && props.panel.source.kind === "recipe"
            ? props.workflow("ui.liquids.create")
            : props.text("save")}
        </SaveButton>
      </Show>
      <Show when={props.panel.kind === "premix-mix"}>
        <button type="submit" form="premix-stock-mix" disabled={props.critical || !props.mixReady}>
          <Icon name="reset" />
          {props.workflow("ui.actions.mixFromStock")}
        </button>
      </Show>
      <Show when={props.panel.kind === "ingredient"}>
        <Show
          when={props.panel.kind === "ingredient" && props.panel.editing}
          fallback={
            <button
              type="button"
              onClick={() => {
                if (props.panel.kind === "ingredient") props.onEdit({ ...props.panel, editing: true });
              }}
            >
              <Icon name="edit" />
              {props.text("edit")}
            </button>
          }
        >
          <SaveButton type="submit" form="real-ingredient-editor" disabled={props.critical}>
            {props.text("save")}
          </SaveButton>
        </Show>
      </Show>
    </>
  );
}
