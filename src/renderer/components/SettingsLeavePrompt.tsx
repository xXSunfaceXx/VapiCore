import type { LabelKey } from "../labels";
import { StatusMessage } from "../status/Status";
export function SettingsLeavePrompt(props: {
  text: (key: LabelKey) => string;
  busy: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  return (
    <StatusMessage
      decision
      level="warning"
      source="settings-leave"
      actions={[
        { id: "keep", label: props.text("keep"), run: props.onKeep },
        {
          id: "discard",
          label: props.text("discard"),
          run: props.onDiscard,
          disabled: props.busy,
          danger: true
        }
      ]}
    >
      {props.text("unsaved")}
    </StatusMessage>
  );
}
