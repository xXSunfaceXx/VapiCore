import { splitProps, type JSX } from "solid-js";
import { Icon } from "./Icon";
import { useActionFeedback } from "./PointerFeedback";

const submitClicks = new WeakMap<HTMLElement, () => void>();

// Native form submission follows the button click and keeps the app's form validation in control.
export function saveConfirmation(event: SubmitEvent) {
  const button = event.submitter;
  if (!button) return;
  const confirm = submitClicks.get(button);
  submitClicks.delete(button);
  return confirm;
}

type SaveButtonProps = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  onSave?: (confirm?: () => void) => void;
};
export function SaveButton(props: SaveButtonProps) {
  const feedback = useActionFeedback();
  const [local, attributes] = splitProps(props, ["onSave", "children"]);
  return (
    <button
      {...attributes}
      data-save-button
      onClick={(event) => {
        const confirm = feedback?.begin("save", event);
        if (local.onSave) local.onSave(confirm);
        else if (confirm) {
          const button = event.currentTarget;
          submitClicks.set(button, confirm);
          window.setTimeout(() => {
            if (submitClicks.get(button) === confirm) submitClicks.delete(button);
          }, 0);
        }
      }}
    >
      <Icon name="save" />
      {local.children}
    </button>
  );
}
