import { actionTargetIds } from "../list-actions/selection";
import { metadataLabels } from "./model";
import type { MetadataAction, MetadataSelection } from "../../../shared/application/metadata-contract";
import type { MenuAction } from "../../components/ContextMenu";
import type { WorkflowText } from "../text";

export function metadataMenuActions(options: {
  group: MetadataSelection["group"];
  rows: readonly { id: string }[];
  selected: ReadonlySet<string>;
  blocked: boolean;
  stockEditable: boolean;
  targetId?: string;
  text: WorkflowText;
  open: (selection: MetadataSelection, action: MetadataAction) => void;
}): MenuAction[] {
  if (options.blocked) return [];
  const targets = actionTargetIds(options.rows, options.selected, options.targetId);
  const multiple = targets.length > 1;
  if (!targets.length) return [];
  const actions: MetadataAction[] = [];
  if (options.stockEditable && options.group !== "recipes") actions.push("stock");
  if (
    (options.group === "ingredients" && (options.stockEditable || multiple)) ||
    (options.group === "premixes" && options.stockEditable)
  )
    actions.push("storage");
  if (multiple && options.group === "ingredients") actions.push("price");
  if (multiple) actions.push("rating", "category");
  return actions.map((action) => ({
    icon:
      action === "storage"
        ? "storage"
        : action === "price"
          ? "price"
          : action === "stock"
            ? "add"
            : action === "rating"
              ? "starFull"
              : "aromaCategory",
    label: options.text(metadataLabels[action]),
    run: () => options.open({ group: options.group, ids: [...targets] }, action)
  }));
}
