import type { JSX } from "solid-js";
import { Icon, type IconName } from "./Icon";
import "./settings-heading.css";

export function SettingsHeadingContent(props: { icon: IconName; children: JSX.Element }) {
  return (
    <span class="settings-heading-content">
      <Icon name={props.icon} />
      <span>{props.children}</span>
    </span>
  );
}
