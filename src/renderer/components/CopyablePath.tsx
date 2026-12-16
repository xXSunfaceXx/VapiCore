import { CopyButton } from "./CopyButton";
import "./copyable-path.css";

export function CopyablePath(props: {
  value: string;
  label: string;
  copyLabel: string;
  field: "directory" | "profileDirectory" | "diagnosticLog";
  disabled?: boolean;
  onCopy: (confirm?: () => void) => void;
}) {
  return (
    <div class="copyable-path profile-path-field">
      <code tabIndex={0} aria-label={props.label}>
        {props.value}
      </code>
      <CopyButton
        class="icon-button"
        data-copy-location={props.field}
        aria-label={props.copyLabel + ": " + props.label}
        title={props.copyLabel}
        disabled={props.disabled}
        onCopy={props.onCopy}
      />
    </div>
  );
}
