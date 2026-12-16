import type { JSX } from "solid-js";
import "./settings-explanation.css";

export function SettingsExplanation(props: { title: string; children: JSX.Element }) {
  return (
    <details class="settings-explanation">
      <summary>{props.title}</summary>
      <div class="settings-explanation-content">{props.children}</div>
    </details>
  );
}
