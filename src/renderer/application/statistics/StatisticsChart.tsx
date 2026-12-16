import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  onMount,
  onCleanup,
  createEffect,
  on
} from "solid-js";
import { observeResize } from "../../components/observeResize";
import { DataTable } from "../../components/DataTable";
import { messages, type Language } from "../../labels";
import { lineSegments, type StatisticsSeries } from "./model";
import type { StatisticsText } from "./text";

export function niceStatisticsMaximum(value: number) {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value / 4));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * magnitude >= value / 4)! * magnitude;
  return 4 * step;
}
export function StatisticsChart(props: {
  labels: string[];
  series: StatisticsSeries[];
  label: string;
  language: Language;
  text: StatisticsText;
  format: (value: number) => string;
  axisFormat?: (value: number) => string;
  minimum?: number;
  mode?: "line" | "bar" | "stacked";
  table?: boolean;
  hidden?: string[];
  onToggle?: (key: string) => void;
  showLegend?: boolean;
}) {
  const [width, setWidth] = createSignal(640);
  const [localHidden, setLocalHidden] = createSignal<string[]>([]);
  const [active, setActive] = createSignal<number | null>(null);
  const tooltipId = createUniqueId();
  const visible = createMemo(() =>
    props.series.filter((s) => !(props.hidden ?? localHidden()).includes(s.key))
  );
  const toggle = (key: string) =>
    props.onToggle
      ? props.onToggle(key)
      : setLocalHidden((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  let container!: HTMLDivElement;
  onMount(() => {
    const measure = () => setWidth(Math.max(240, Math.round(container.clientWidth || 640)));
    measure();
    onCleanup(observeResize([container], measure));
  });
  createEffect(
    on(
      () => [props.labels, props.series],
      () => setActive(null)
    )
  );
  const height = 250,
    left = 100,
    right = 16,
    top = 18,
    bottom = 40;
  const plotWidth = () => width() - left - right;
  const plotHeight = height - top - bottom;
  const bars = () => visible().filter((s) => props.mode !== "stacked" || s.key !== "total");
  const maximum = createMemo(() => {
    let maximum = props.minimum ?? 1;
    for (let index = 0; index < props.labels.length; index++) {
      if (props.mode === "stacked")
        maximum = Math.max(
          maximum,
          bars().reduce((sum, s) => sum + Math.max(0, s.values[index] ?? 0), 0)
        );
      for (const s of visible()) maximum = Math.max(maximum, s.values[index] ?? 0);
    }
    return niceStatisticsMaximum(maximum);
  });
  const slot = () => plotWidth() / Math.max(1, props.labels.length);
  const barWidth = () => Math.min(props.mode === "stacked" ? 48 : 64, slot() * 0.7);
  const xAt = (index: number) => left + slot() * (index + 0.5);
  const yAt = (value: number) => top + (1 - Math.max(0, value) / maximum()) * plotHeight;
  const valueLabel = (s: StatisticsSeries, i: number) =>
    s.valueLabels?.[i] ?? (s.values[i] === null ? props.text("noValue") : props.format(s.values[i] ?? 0));
  const rows = createMemo(() => props.labels.map((label, index) => ({ label, index })));
  const columns = createMemo(() => [
    {
      id: "period",
      label: props.text("period"),
      weight: 1,
      value: (row: { index: number; label: string }) => row.label
    },
    ...visible().map((s, i) => ({
      id: "series" + i,
      label: s.label,
      weight: 1,
      value: (row: { index: number; label: string }) => valueLabel(s, row.index)
    }))
  ]);
  const keyDown = (event: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || !props.labels.length) return;
    event.preventDefault();
    setActive((i) =>
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? props.labels.length - 1
          : Math.max(0, Math.min(props.labels.length - 1, (i ?? 0) + (event.key === "ArrowRight" ? 1 : -1)))
    );
  };
  return (
    <div ref={container} class="statistics-chart">
      <Show when={!props.table}>
        <svg
          viewBox={`0 0 ${width()} ${height}`}
          role="img"
          tabindex="0"
          aria-label={`${props.label}. ${props.text("chartKeys")}`}
          aria-describedby={active() !== null ? tooltipId : undefined}
          onKeyDown={keyDown}
          onFocus={() => setActive(props.labels.length ? 0 : null)}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const x = ((event.clientX - bounds.left) * width()) / bounds.width;
            setActive(
              x < left || x > width() - right || !props.labels.length
                ? null
                : Math.max(0, Math.min(props.labels.length - 1, Math.floor((x - left) / slot())))
            );
          }}
        >
          <For each={[0, 1, 2, 3, 4]}>
            {(tick) => (
              <>
                <line
                  x1={left}
                  x2={width() - right}
                  y1={top + (tick * plotHeight) / 4}
                  y2={top + (tick * plotHeight) / 4}
                  class="statistics-grid"
                />
                <text x={left - 8} y={top + (tick * plotHeight) / 4 + 4} text-anchor="end">
                  {(props.axisFormat ?? props.format)(maximum() * (1 - tick / 4))}
                </text>
              </>
            )}
          </For>
          <path
            d={`M${left},${top} V${height - bottom} H${width() - right}`}
            class="statistics-axis"
            fill="none"
          />
          <For each={props.labels}>
            {(label, i) => (
              <Show
                when={
                  i() %
                    Math.max(
                      1,
                      Math.ceil(props.labels.length / Math.max(1, Math.floor(plotWidth() / 100)))
                    ) ===
                  0
                }
              >
                <text x={xAt(i())} y={height - 12} text-anchor="middle">
                  {label}
                </text>
              </Show>
            )}
          </For>
          <For each={visible()}>
            {(s) => (
              <Show
                when={!props.mode || props.mode === "line" || (props.mode === "stacked" && s.key === "total")}
                fallback={
                  <For each={s.values}>
                    {(value, i) => (
                      <Show when={value !== null && Number.isFinite(value)}>
                        <rect
                          x={
                            props.mode === "stacked"
                              ? xAt(i()) - barWidth() / 2
                              : xAt(i()) -
                                barWidth() / 2 +
                                (bars().indexOf(s) * barWidth()) / Math.max(1, bars().length)
                          }
                          width={
                            props.mode === "stacked" ? barWidth() : barWidth() / Math.max(1, bars().length)
                          }
                          y={yAt(
                            (value ?? 0) +
                              (props.mode === "stacked"
                                ? bars()
                                    .slice(0, bars().indexOf(s))
                                    .reduce((sum, entry) => sum + (entry.values[i()] ?? 0), 0)
                                : 0)
                          )}
                          height={Math.max(0, ((value ?? 0) / maximum()) * plotHeight)}
                          fill={s.color}
                          opacity="0.85"
                        >
                          <title>
                            {props.labels[i()]}: {s.label}: {valueLabel(s, i())}
                          </title>
                        </rect>
                      </Show>
                    )}
                  </For>
                }
              >
                <For each={lineSegments(s.values)}>
                  {(segment) => (
                    <>
                      <polyline
                        points={segment.map((p) => `${xAt(p.index)},${yAt(p.value)}`).join(" ")}
                        fill="none"
                        stroke={s.color}
                        stroke-width="2.2"
                        stroke-linejoin="round"
                        stroke-linecap="round"
                        stroke-dasharray={s.dashed ? "5 5" : undefined}
                      />
                      <For each={segment}>
                        {(p) => (
                          <circle cx={xAt(p.index)} cy={yAt(p.value)} r="2.5" fill={s.color}>
                            <title>
                              {props.labels[p.index]}: {s.label}: {valueLabel(s, p.index)}
                            </title>
                          </circle>
                        )}
                      </For>
                    </>
                  )}
                </For>
              </Show>
            )}
          </For>
          <Show when={active() !== null}>
            <line
              x1={xAt(active() ?? 0)}
              x2={xAt(active() ?? 0)}
              y1={top}
              y2={height - bottom}
              class="statistics-cursor"
            />
          </Show>
        </svg>
        <Show when={active() !== null}>
          <div id={tooltipId} class="statistics-tooltip" role="tooltip" aria-live="polite">
            <strong>{props.labels[active() ?? 0]}</strong>
            <For each={visible()}>
              {(s) => (
                <span>
                  <i style={{ "background-color": s.color }} />
                  {s.label}: {valueLabel(s, active() ?? 0)}
                </span>
              )}
            </For>
          </div>
        </Show>
      </Show>
      <div class={props.table ? "statistics-data-table" : "statistics-accessible"}>
        <DataTable
          label={props.label}
          rows={rows()}
          columns={columns()}
          rowId={(row) => String(row.index)}
          language={props.language}
          text={(key) => messages[props.language][key]}
        />
      </div>
      <Show when={props.showLegend !== false}>
        <div class="statistics-legend" aria-label={props.text("lines")}>
          <For each={props.series.map((s) => s.key)}>
            {(key) => {
              const series = () => props.series.find((s) => s.key === key);
              return (
                <button
                  type="button"
                  aria-pressed={!(props.hidden ?? localHidden()).includes(key)}
                  onClick={() => toggle(key)}
                  title={series()?.label}
                >
                  <i style={{ "background-color": series()?.color }} aria-hidden="true" />
                  {series()?.label}
                </button>
              );
            }}
          </For>
        </div>
      </Show>
    </div>
  );
}
