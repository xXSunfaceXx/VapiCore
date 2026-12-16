import type { ListAction, ListActionSelection } from "../../shared/application/list-actions-contract";
import type { createDrawerState } from "../drawer-state";
import type { WorkspacePanel } from "./workspace-panel";

type Request = { selection: ListActionSelection; action: ListAction };

export function drawerListActionOverlaps(
  panel: WorkspacePanel | null,
  selection: ListActionSelection,
  action: ListAction
): boolean {
  if (!panel || !["delete", "empty-stock", "ingredients"].includes(action)) return false;
  const overlaps = (group: ListActionSelection["group"], ids: readonly string[]) =>
    group === selection.group && ids.some((id) => selection.ids.includes(id));
  switch (panel.kind) {
    case "ingredient":
      return overlaps("ingredients", [panel.row.id]);
    case "atf-usage":
      return overlaps("ingredients", [panel.id]);
    case "shopping-details":
      return overlaps("shopping", [panel.id]);
    case "shopping-intake":
      return overlaps("shopping", panel.ids);
    case "liquid-details":
      return overlaps("liquids", [panel.id]);
    case "packages":
    case "metadata":
      return overlaps(panel.selection.group, panel.selection.ids);
    case "production":
      return overlaps("recipes", [panel.source.id]);
    case "premix-mix":
      return overlaps("premixes", [panel.id]);
    case "details":
      return (
        !!panel.recipe &&
        overlaps(panel.recipe.recipe.is_premix ? "premixes" : "recipes", [panel.recipe.recipe.id])
      );
    case "exchange":
      return (
        panel.target.mode === "export" && !!panel.target.ids && overlaps(panel.target.group, panel.target.ids)
      );
    default:
      return false;
  }
}

/** An unrelated drawer keeps its draft. A conflicting drawer uses its normal discard prompt first. */
export function createWorkspaceListActions(options: {
  drawer: ReturnType<typeof createDrawerState<WorkspacePanel>>;
  blocked: () => boolean;
  run: (selection: ListActionSelection, action: ListAction) => Promise<void>;
}) {
  let pending: { panel: WorkspacePanel; request: Request } | null = null;
  const cancel = () => {
    pending = null;
  };
  return {
    cancel,
    start: async (selection: ListActionSelection, action: ListAction) => {
      if (options.blocked() || options.drawer.pending()) return;
      cancel();
      const request = { selection: { ...selection, ids: [...selection.ids] }, action };
      const panel = options.drawer.current();
      if (panel && drawerListActionOverlaps(panel, selection, action)) {
        options.drawer.close();
        if (options.drawer.current()) {
          pending = { panel, request };
          return;
        }
      }
      await options.run(request.selection, request.action);
    },
    discard: async () => {
      if (pending && options.blocked()) return;
      const next = pending;
      cancel();
      const continueAction =
        next && options.drawer.current() === next.panel && options.drawer.pending()?.next === null;
      options.drawer.discard();
      if (continueAction && !options.drawer.current())
        await options.run(next.request.selection, next.request.action);
    },
    keepEditing: () => {
      cancel();
      options.drawer.keepEditing();
    }
  };
}
