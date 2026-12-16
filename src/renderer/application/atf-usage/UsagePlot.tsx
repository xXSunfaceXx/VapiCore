import { For, createUniqueId } from "solid-js";
import type { AtfChartData } from "./chart";

export function UsagePlot(props: {
  chart: AtfChartData;
  label: string;
  series?: readonly ("total" | "private" | "public")[];
}) {
  const clipId = "atf-plot-" + createUniqueId();
  const chart = () => props.chart;
  return (
    <svg
      class="atf-usage-svg"
      viewBox={`0 0 ${chart().width} ${chart().height}`}
      role="img"
      aria-label={props.label}
    >
      <title>{props.label}</title>
      <defs>
        <clipPath id={clipId}>
          <rect
            x={chart().left}
            y={chart().top}
            width={chart().width - chart().left - chart().right}
            height={chart().height - chart().top - chart().bottom}
          />
        </clipPath>
      </defs>
      <For each={chart().yTicks}>
        {(tick) => (
          <>
            <line
              class="atf-grid"
              x1={chart().left}
              y1={tick.y}
              x2={chart().width - chart().right}
              y2={tick.y}
            />
            <text class="atf-tick" x={chart().left - 6} y={tick.y + 4} text-anchor="end">
              {tick.label}
            </text>
          </>
        )}
      </For>
      <For each={chart().xTicks}>
        {(tick) => (
          <>
            <line
              class="atf-grid"
              x1={tick.x}
              x2={tick.x}
              y1={chart().top}
              y2={chart().height - chart().bottom}
            />
            <text class="atf-tick" x={tick.x} y={chart().height - chart().bottom + 18} text-anchor="middle">
              {tick.label}
            </text>
          </>
        )}
      </For>
      <For each={chart().xMinorTicks}>
        {(tick) => (
          <line
            class="atf-grid atf-grid-minor"
            x1={tick.x}
            x2={tick.x}
            y1={chart().top}
            y2={chart().height - chart().bottom}
          />
        )}
      </For>
      <path
        class="atf-axis"
        d={`M${chart().left} ${chart().top} V${chart().height - chart().bottom} H${chart().width - chart().right}`}
      />
      <g clip-path={`url(#${clipId})`}>
        <For each={props.series ?? (["private", "public", "total"] as const)}>
          {(kind) => (
            <g class={`atf-series-${kind}`}>
              <path class="atf-series-path" d={chart()[`${kind}Path`]} />
              <For each={chart()[`${kind}Points`].length <= 100 ? chart()[`${kind}Points`] : []}>
                {(point) => <circle class="atf-series-dot" cx={point.x} cy={point.y} r="2" />}
              </For>
            </g>
          )}
        </For>
      </g>
    </svg>
  );
}
