import type { PackageSelection } from "../../../shared/application/packages-contract";
import type { MenuAction } from "../../components/ContextMenu";
import type { WorkflowText } from "../text";
import { actionTargetIds } from "../list-actions/selection";
export type PackageHandler = (selection: PackageSelection) => void;
export function packageMenu(options: {
  group: PackageSelection["group"];
  rows: readonly { id: string }[];
  selected: ReadonlySet<string>;
  targetId: string;
  enabled: boolean;
  blocked: boolean;
  text: WorkflowText;
  open?: PackageHandler;
}): MenuAction[] {
  if (!options.enabled || options.blocked || !options.open) return [];
  const ids = actionTargetIds(options.rows, options.selected, options.targetId);
  return [
    {
      label: options.text("ui.packages.managerTitle"),
      icon: "liquids",
      run: () => options.open?.({ group: options.group, ids: [...ids] })
    }
  ];
}
