import { Show } from "solid-js";
import type { WorkflowText } from "../text";

export function PackageActiveBadge(props: { active: boolean; text: WorkflowText }) {
  return (
    <Show when={props.active}>
      <span class="package-active">
        <span class="package-active-dot" aria-hidden="true" />
        {props.text("packageActive")}
      </span>
    </Show>
  );
}
