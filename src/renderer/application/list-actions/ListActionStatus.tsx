import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { LabelKey } from "../../labels";
import { errorText, type WorkflowText } from "../text";
import type { ListActionStore } from "./store";
export function ListActionStatus(props: {
  store: ListActionStore;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
}) {
  return (
    <>
      <Show when={!props.store.pending() ? props.store.confirmation() : null}>
        {(command) => (
          <StatusMessage
            source="list-action-confirm"
            level="warning"
            decision
            actions={[
              {
                id: "cancel",
                label: props.workflow("ui.actions.cancel"),
                disabled: props.store.busy(),
                run: props.store.cancel
              },
              {
                id: command().action,
                label: props.workflow(
                  command().action === "empty-stock" ? "ui.actions.emptyStock" : "ui.actions.delete"
                ),
                danger: true,
                disabled: props.store.busy(),
                run: () => void props.store.confirm()
              }
            ]}
          >
            {command().action === "empty-stock"
              ? props.workflow("status.confirmClearRecipeStock", { name: props.store.confirmationName() })
              : command().group === "liquids"
                ? props.workflow(
                    command().targets.length === 1
                      ? "ui.liquids.deleteConfirm_one"
                      : "ui.liquids.deleteConfirm_other",
                    { count: command().targets.length }
                  )
                : props.text(command().group) +
                  ": " +
                  props.workflow("ui.common.confirmDeleteMany", { count: command().targets.length }) +
                  " " +
                  props.workflow(
                    command().group === "ingredients"
                      ? "ui.common.deleteIngredientsDetail"
                      : command().group === "shopping"
                        ? "listShoppingDeleteDetail"
                        : "ui.common.deleteRecipesDetail"
                  )}
          </StatusMessage>
        )}
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage source="list-action-busy" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="list-action-error"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[
            { id: "retry", label: props.workflow("ui.common.retry"), run: () => void props.store.retry() },
            ...(!props.store.pending()
              ? [{ id: "cancel", label: props.workflow("ui.actions.cancel"), run: props.store.cancel }]
              : [])
          ]}
        >
          {props.store.pending() && props.store.error() !== "LOCATION_WRITE_FAILED"
            ? props.workflow("metadataPending")
            : props.store.error() === "WRITE_CONFLICT"
              ? props.workflow("listActionChanged")
              : errorText(props.store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={props.store.refreshFailed()}>
        <StatusMessage
          source="list-action-refresh"
          level="warning"
          actions={[
            {
              id: "refresh",
              label: props.workflow("refresh"),
              disabled: props.store.busy(),
              run: () => void props.store.refresh()
            }
          ]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={props.store.result() && !props.store.refreshFailed()}>
        <StatusMessage
          source="list-action-result"
          level={
            props.store.result()!.action === "recipe-shopping" && props.store.result()!.matched === 0
              ? "warning"
              : "success"
          }
        >
          {props.store.result()!.action === "delete"
            ? props.workflow("status.bulkDeleteDone", { count: props.store.result()!.changed })
            : props.store.result()!.action === "empty-stock"
              ? props.workflow("status.recipeStockCleared")
              : props.store.result()!.action === "recipe-shopping" && props.store.result()!.matched === 0
                ? props.workflow("status.recipeShoppingNoFlavors")
                : props.workflow(
                    props.store.result()!.action === "ingredients"
                      ? "listIngredientsDone"
                      : "listShoppingDone",
                    {
                      added: props.store.result()!.changed,
                      existing:
                        (props.store.result()!.matched ?? props.store.result()!.selected) -
                        props.store.result()!.changed
                    }
                  )}
        </StatusMessage>
      </Show>
    </>
  );
}
