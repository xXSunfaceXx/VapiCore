import { For, Show } from "solid-js";
import type { StorageDescription } from "../application/storage/presentation";

export function StorageBadge(props: { location: StorageDescription }) {
  return (
    <Show when={props.location.text} fallback="—">
      <span class="storage-badge-strip">
        <span class="storage-badge" style={props.location.colors}>
          {props.location.primary}
        </span>
        <For each={props.location.additional}>
          {(group) => (
            <span
              class="storage-badge storage-badge-count"
              title={group.name + " (+" + group.count + ")"}
              style={group.colors}
            >
              +{group.count}
            </span>
          )}
        </For>
      </span>
    </Show>
  );
}
