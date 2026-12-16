import { actionTargetIds } from "../list-actions/selection";
import type { MenuAction } from "../../components/ContextMenu";
import type { WorkflowText } from "../text";
export function intakeMenu(options: {
  rows: readonly { id: string }[];
  selected: ReadonlySet<string>;
  targetId: string;
  blocked: boolean;
  packageManagementEnabled: boolean;
  text: WorkflowText;
  run?: (ids: string[]) => void;
}): MenuAction[] {
  const ids = actionTargetIds(options.rows, options.selected, options.targetId);
  if (options.blocked || !options.run || !ids.length) return [];
  return [
    {
      label: options.text(
        options.packageManagementEnabled ? "ui.packages.managerTitle" : "ui.shopping.restock"
      ),
      icon: options.packageManagementEnabled ? "liquids" : "add",
      run: () => options.run?.(ids)
    }
  ];
}
