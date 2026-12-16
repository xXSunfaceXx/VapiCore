import { For } from "solid-js";
import type { LabelKey } from "../labels";

const groups = ["calculatorColors", "steepingColors", "stockAlarmColors", "shoppingOwnedColors"] as const;

export function FunctionalColorsOverview(props: { text: (key: LabelKey) => string }) {
  return (
    <section class="functional-colors-overview">
      <ul role="list">
        <For each={groups}>{(group) => <li>{props.text(group)}</li>}</For>
      </ul>
    </section>
  );
}
