import { UsagePlot } from "./UsagePlot";
import { formatDate } from "../../format-date";
import {
  For,
  Show,
  batch,
  createMemo,
  createSignal,
  createUniqueId,
  onCleanup,
  onMount,
  untrack
} from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { observeResize } from "../../components/observeResize";
import { isFaCfManufacturer } from "../calculator/manufacturer";
import { buildAtfChartData, sortUsageSeries, sumUsageSeries, usageChartRange } from "./chart";
import { createAtfUsageStore } from "./store";
import { atfUsageText } from "./text";
import "./usage.css";

export function AtfUsagePanel(props: {
  bridge: Pick<ProfileBridge, "loadAtfUsage" | "cancelAtfUsage">;
  ingredientId: string;
  language: Language;
  onUpdated: () => void;
}) {
  const store = createAtfUsageStore(untrack(() => props.bridge));
  const text = () => atfUsageText(props.language);
  const stats = () => store.data()?.stats;
  const [refreshRequested, setRefreshRequested] = createSignal(false);
  const feedback = createMemo(() => {
    if (store.loading()) return;
    const error = store.error();
    const code = error ?? store.data()?.notice;
    if (!code) return;
    if (code === "ATF_USAGE_OFFLINE") {
      if (refreshRequested())
        return { source: "atf-usage-offline", level: "warning", message: text()(code) } as const;
      return;
    }
    if (error) return { source: "atf-usage-error", level: "error", message: text()(error) } as const;
    return {
      source: "atf-usage-cache",
      level: "warning",
      message: text()("cachedFallback", { reason: text()(code) })
    } as const;
  });
  const [limit, setLimit] = createSignal(5);
  const [width, setWidth] = createSignal(300);
  const sliderId = "atf-limit-" + createUniqueId();
  let container!: HTMLDivElement;
  const number = (value: number, decimals = 2) =>
    new Intl.NumberFormat(props.language, { maximumFractionDigits: decimals }).format(value);
  const series = createMemo(() => ({
    total: sortUsageSeries(stats()?.usage.total ?? []),
    public: sortUsageSeries(stats()?.usage.public ?? []),
    private: sortUsageSeries(stats()?.usage.private ?? [])
  }));
  const range = createMemo(() => usageChartRange(Object.values(series()), stats()?.recMaxPercent ?? 0));
  const hasUsage = createMemo(() =>
    Object.values(series()).some((points) => points.some((point) => point.recipes > 0))
  );
  const counts = createMemo(() => ({
    total: Math.max(stats()?.recipes ?? 0, sumUsageSeries(series().total)),
    public: sumUsageSeries(series().public),
    private: sumUsageSeries(series().private)
  }));
  const vendor = () => {
    const name = stats()?.vendorName ?? "";
    const abbreviation = stats()?.vendorAbbr ?? "";
    return isFaCfManufacturer(name) || isFaCfManufacturer(abbreviation)
      ? "FA/CF"
      : name && abbreviation
        ? `${name} (${abbreviation})`
        : name || abbreviation || "—";
  };
  const chart = createMemo(() =>
    buildAtfChartData({
      baseWidth: width(),
      baseHeight: Math.min(420, Math.max(250, width() * 0.6)),
      language: props.language,
      limit: limit(),
      seriesTotal: series().total,
      seriesPublic: series().public,
      seriesPrivate: series().private
    })
  );
  const updated = () => formatDate(store.data()?.updatedAt, props.language);
  const load = (refresh = false) => {
    const pending = batch(() => {
      setRefreshRequested(refresh);
      return store.load(props.ingredientId, refresh);
    });
    void pending.then((result) =>
      untrack(() => {
        if (!result || (refresh && result.notice)) return;
        setLimit(range().initial);
        if (result.source === "network" || refresh) props.onUpdated();
      })
    );
  };
  onMount(() => {
    const stopObserving = observeResize([container], ([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    onCleanup(stopObserving);
    load();
  });
  return (
    <div class="atf-usage" ref={container} aria-busy={store.loading()}>
      <div class="atf-usage-actions">
        <button type="button" disabled={store.loading()} onClick={() => load(true)}>
          {text()("refresh")}
        </button>
      </div>
      <Show when={store.loading()}>
        <StatusMessage source="atf-usage-loading" active level="info">
          {text()("loading")}
        </StatusMessage>
      </Show>
      <Show when={feedback()}>
        {(entry) => (
          <StatusMessage source={entry().source} level={entry().level}>
            {entry().message}
          </StatusMessage>
        )}
      </Show>
      <Show when={!store.loading() && !store.error() && store.data()?.stale && !store.data()?.notice}>
        <StatusMessage source="atf-usage-stale" level="info">
          {text()("stale")}
        </StatusMessage>
      </Show>
      <Show when={!stats() && store.error() === "ATF_USAGE_OFFLINE"}>
        <p class="atf-usage-empty">{text()("noUsage")}</p>
      </Show>
      <Show when={stats()}>
        {(value) => (
          <>
            <header class="atf-usage-heading">
              <h3>{value().flavorName}</h3>
              <p>
                {text()("manufacturer")}: {vendor()}
              </p>
            </header>
            <dl class="atf-usage-summary">
              <div>
                <dt>{text()("recipesUsingFlavor")}</dt>
                <dd>{number(counts().total, 0)}</dd>
              </div>
              <div>
                <dt>{text()("averageUsage")}</dt>
                <dd>{number(value().averagePercent)} %</dd>
              </div>
              <div>
                <dt>{text()("recommendedUsage")}</dt>
                <dd>
                  {number(value().recMinPercent)}–{number(value().recMaxPercent)} %
                </dd>
              </div>
            </dl>
            <section class="atf-usage-graph" aria-label={text()("usageTitle")}>
              <h3>{text()("usageTitle")}</h3>
              <Show when={hasUsage()} fallback={<p class="atf-usage-empty">{text()("noUsage")}</p>}>
                <div class="atf-usage-legend">
                  <For each={["total", "public", "private"] as const}>
                    {(kind) => (
                      <span class={`atf-series-${kind}`}>
                        <i aria-hidden="true" />
                        <span>
                          {text()(kind === "total" ? "all" : kind)} {number(counts()[kind], 0)}
                        </span>
                      </span>
                    )}
                  </For>
                </div>
                <div class="atf-usage-axis-label">{text()("axisRecipes")}</div>
                <UsagePlot chart={chart()} label={text()("chartAria") + " · " + value().flavorName} />
                <div class="atf-usage-axis-label atf-usage-axis-percent">{text()("axisPercent")}</div>
                <Show
                  when={
                    ![...chart().totalPoints, ...chart().publicPoints, ...chart().privatePoints].some(
                      (point) => point.recipes > 0
                    )
                  }
                >
                  <p class="atf-usage-empty">{text()("outsideRange")}</p>
                </Show>
                <label class="atf-usage-limit" for={sliderId}>
                  <span>
                    {text()("limit")}: {number(limit(), 1)} %
                  </span>
                  <input
                    id={sliderId}
                    type="range"
                    min="0.1"
                    max={range().maximum}
                    step="0.1"
                    value={limit()}
                    onInput={(event) => {
                      const next = Number(event.currentTarget.value);
                      if (Number.isFinite(next))
                        setLimit(Math.min(range().maximum, Math.max(0.1, Math.round(next * 10) / 10)));
                    }}
                  />
                </label>
              </Show>
            </section>
            <p class="atf-usage-updated">
              {text()("cachedAt")}: {updated()}
            </p>
          </>
        )}
      </Show>
    </div>
  );
}
