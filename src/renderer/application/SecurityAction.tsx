import type { JSX } from "solid-js";
import { Icon, type IconName } from "../components/Icon";

export function SecurityAction(props: { icon: IconName; children: JSX.Element }) {
  return (
    <div class="security-action">
      <span class="security-action-icon" aria-hidden="true">
        <Icon name={props.icon} />
      </span>
      {props.children}
    </div>
  );
}
