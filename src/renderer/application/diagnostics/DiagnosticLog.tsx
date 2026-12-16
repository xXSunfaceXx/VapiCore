import { formatDate } from "../../format-date";
import { createEffect, createMemo, For, Show } from "solid-js";

export function DiagnosticLog(props: { content: string; label: string; empty: string; language: string }) {
  let element!: HTMLPreElement;
  let following = true;
  const lines = createMemo(() => props.content.split(/\r?\n/));
  const level = (line: string) =>
    /^\d{4}-\d{2}-\d{2}T\S+\s+\[(DEBUG|INFO|WARN|ERROR)\]/.exec(line)?.[1]?.toLowerCase();
  createEffect(() => {
    lines();
    queueMicrotask(() => {
      if (following && element?.isConnected) element.scrollTop = element.scrollHeight;
    });
  });
  return (
    <pre
      ref={element}
      class="diagnostics-output diagnostics-log"
      data-output="log"
      role="log"
      aria-live="off"
      aria-label={props.label}
      tabIndex={0}
      onScroll={() => {
        following = element.scrollHeight - element.clientHeight - element.scrollTop < 8;
      }}
    >
      <Show when={props.content} fallback={<span class="muted">{props.empty}</span>}>
        <For each={lines()}>
          {(line, index) => (
            <span data-log-level={level(line)}>
              {line.replace(
                /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z(?= \[(?:DEBUG|INFO|WARN|ERROR)\])/,
                (timestamp) => formatDate(timestamp, props.language, true)
              )}
              {index() < lines().length - 1 ? "\n" : ""}
            </span>
          )}
        </For>
      </Show>
    </pre>
  );
}
