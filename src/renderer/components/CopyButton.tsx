import { splitProps, type JSX } from "solid-js";
import { Icon } from "./Icon";
import { useActionFeedback } from "./PointerFeedback";

type CopyButtonProps = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "onCopy" | "onClick"> & {
  onCopy: (confirm?: () => void) => void;
};

export function CopyButton(props: CopyButtonProps) {
  const feedback = useActionFeedback();
  const [local, attributes] = splitProps(props, ["onCopy", "children"]);
  return (
    <button {...attributes} type="button" onClick={(event) => local.onCopy(feedback?.begin("copy", event))}>
      {local.children ?? <Icon name="copy" />}
    </button>
  );
}
