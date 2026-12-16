import { For } from "solid-js";
import { StarIcon } from "./StarIcon";

export function StarRating(props: {
  value: number;
  tone?: "ingredient" | "recipe";
  label: string;
  disabled?: boolean;
  onChange: (rating: number) => void;
}) {
  return (
    <div class="star-rating" data-tone={props.tone ?? "recipe"} role="group" aria-label={props.label}>
      <For each={[1, 2, 3, 4, 5]}>
        {(rating) => (
          <button
            type="button"
            class="rating-star"
            disabled={props.disabled}
            aria-label={`${props.label}: ${rating}`}
            aria-pressed={props.value >= rating}
            title={`${props.value} / 5`}
            onClick={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const half = event.detail > 0 && event.clientX < bounds.left + bounds.width / 2;
              const next = rating - (half ? 0.5 : 0);
              props.onChange(next === props.value ? 0 : next);
            }}
          >
            <StarIcon fill={props.value - rating + 1} />
          </button>
        )}
      </For>
    </div>
  );
}
