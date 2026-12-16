import { For } from "solid-js";
import { Icon } from "./Icon";

export function StarIcon(props: { fill: number }) {
  return (
    <Icon
      name={props.fill >= 1 ? "starFull" : props.fill >= 0.5 ? "starHalf" : "starEmpty"}
      class="rating-star-glyph"
    />
  );
}

export function StarIcons(props: { value: number }) {
  return (
    <span class="rating-icons" aria-hidden="true">
      <For each={[1, 2, 3, 4, 5]}>{(star) => <StarIcon fill={props.value - star + 1} />}</For>
    </span>
  );
}
