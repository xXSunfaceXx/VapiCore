import type { ListAction, ListActionSelection } from "../../../shared/application/list-actions-contract";
import type { MenuAction } from "../../components/ContextMenu";
import type { WorkflowText } from "../text";
import { actionTargetIds } from "./selection";
export type ListActionHandler = (selection: ListActionSelection, action: ListAction) => void;
export function listActionMenu(options: {
  group: ListActionSelection["group"];
  rows: readonly { id: string }[];
  selected: ReadonlySet<string>;
  targetId: string;
  blocked: boolean;
  text: WorkflowText;
  run?: ListActionHandler;
  stockEditable?: boolean;
  clearSelection?: () => void;
}): MenuAction[] {
  if (options.blocked) return [];
  const ids = actionTargetIds(options.rows, options.selected, options.targetId);
  if (!ids.length) return [];
  const menu: MenuAction[] = [];
  const add = (action: ListAction, icon: MenuAction["icon"], label: Parameters<WorkflowText>[0]) => {
    if (options.run)
      menu.push({
        icon,
        label: options.text(label),
        run: () => options.run?.({ group: options.group, ids: [...ids] }, action)
      });
  };
  if (options.group === "shopping") add("ingredients", "add", "listAddToIngredients");
  if (options.group === "ingredients") add("shopping", "shopping", "ui.actions.addToShoppingList");
  if (["recipes", "premixes"].includes(options.group) && ids.length === 1)
    add("recipe-shopping", "shopping", "ui.actions.addRecipeFlavorsToShoppingList");
  if (options.group === "premixes" && options.stockEditable && ids.length === 1)
    add("empty-stock", "reset", "ui.actions.emptyStock");
  if (options.selected.size && options.clearSelection)
    menu.push({
      icon: "close",
      danger: true,
      label: options.text("ui.bulkEdit.clearSelection"),
      run: options.clearSelection
    });
  add("delete", "remove", "ui.actions.delete");
  return menu;
}
