import type { JSX } from "solid-js";

/** Native disclosure keeps controls and chart state mounted while collapsed. */
export function StatisticsSection(props: {
  name: string;
  title: string;
  initiallyOpen?: boolean;
  class?: string;
  busy?: boolean;
  children: JSX.Element;
}) {
  return (
    <article class={props.class} data-statistics-section={props.name} aria-busy={props.busy}>
      <details open={props.initiallyOpen ?? false}>
        <summary class="statistics-section-toggle">
          <h2>{props.title}</h2>
          <span class="dropdown-indicator" aria-hidden="true" />
        </summary>
        <div class="statistics-section-content">{props.children}</div>
      </details>
    </article>
  );
}
