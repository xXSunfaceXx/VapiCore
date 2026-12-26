import { For, Show, createSignal, createMemo, createUniqueId, onCleanup, onMount } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { IngredientCurveResult } from "../../../shared/application/atf-usage-contract";
import type { Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { unwrap } from "../operation";
import { AtfUsagePanel } from "./AtfUsagePanel";
import { buildAtfChartData, usageChartRange } from "./chart";
import { UsagePlot } from "./UsagePlot";
import { atfUsageText } from "./text";
import "./usage.css";

type CurveTab = "atf" | "local";

export function IngredientCurvePanel(props: {
  bridge: Pick<ProfileBridge, "getIngredientCurve" | "loadAtfUsage" | "cancelAtfUsage">;
  ingredientId: string;
  language: Language;
  onUpdated: () => void;
}) {
  const [data, setData] = createSignal<IngredientCurveResult>();
  const tabId = "curve-" + createUniqueId();
  const [tab, setTab] = createSignal<CurveTab>("atf");
  const tabs = createMemo<CurveTab[]>(() => (data()?.hasAtf ? ["atf", "local"] : ["local"]));
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const text = () => atfUsageText(props.language);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const load = async () => {
    if (busy() || disposed) return;
    const initial = !data();
    setBusy(true);
    setFailed(false);
    try {
      const result = await unwrap(
        props.bridge.getIngredientCurve({
          id: props.ingredientId,
          ...(initial ? { preferAtf: true } : {})
        })
      );
      if (disposed) return;
      if (!result.hasAtf) setTab("local");
      setData(result);
    } catch {
      if (!disposed) setFailed(true);
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  onMount(() => void load());
  const select = (next: CurveTab) => {
    if (next === tab()) return;
    setTab(next);
    if (next === "local" && !data()?.distribution) void load();
  };
  const navigate = (event: KeyboardEvent) => {
    if (tabs().length < 2) return;
    let next: CurveTab;
    if (event.key === "Home") next = "atf";
    else if (event.key === "End") next = "local";
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight")
      next = tab() === "atf" ? "local" : "atf";
    else return;
    event.preventDefault();
    select(next);
    document.getElementById(tabId + "-" + next)?.focus();
  };
  const chart = createMemo(() => {
    const points = data()?.distribution?.points ?? [];
    return buildAtfChartData({
      baseWidth: 400,
      baseHeight: 270,
      language: props.language,
      limit: usageChartRange([points], 0).maximum,
      seriesTotal: points,
      seriesPublic: [],
      seriesPrivate: []
    });
  });
  const number = (n: number) => new Intl.NumberFormat(props.language, { maximumFractionDigits: 2 }).format(n);
  return (
    <section class="ingredient-curve-panel">
      <Show when={data()}>
        <div class="ingredient-curve-tabs" role="tablist" aria-label={text()("title")} onKeyDown={navigate}>
          <For each={tabs()}>
            {(key) => (
              <button
                type="button"
                role="tab"
                id={tabId + "-" + key}
                aria-selected={tab() === key}
                aria-controls={tabId + "-panel"}
                tabIndex={tab() === key ? 0 : -1}
                onClick={() => select(key)}
              >
                {text()(key === "atf" ? "atfTab" : "own")}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div
        id={tabId + "-panel"}
        role={data() ? "tabpanel" : undefined}
        aria-labelledby={data() ? tabId + "-" + tab() : undefined}
      >
        <Show when={data()?.hasAtf && tab() === "atf"}>
          <AtfUsagePanel
            bridge={props.bridge}
            ingredientId={props.ingredientId}
            language={props.language}
            onUpdated={props.onUpdated}
          />
        </Show>
        <Show when={!data() || tab() === "local"}>
          <Show when={busy()}>
            <p class="atf-usage-empty">{text()("loading")}</p>
          </Show>
          <Show when={failed()}>
            <StatusMessage source="ingredient-curve-error" level="error">
              {text()("localError")}
            </StatusMessage>
            <button type="button" onClick={() => void load()}>
              {text()("retry")}
            </button>
          </Show>
          <Show when={data()?.distribution}>
            {(distribution) => (
              <div class="atf-usage">
                <header class="atf-usage-heading">
                  <h3>{data()!.name}</h3>
                  <p>{data()!.manufacturer}</p>
                </header>
                <Show
                  when={distribution().recipes > 0}
                  fallback={<p class="atf-usage-empty">{text()("noOwn")}</p>}
                >
                  <dl class="atf-usage-summary">
                    <div>
                      <dt>{text()("recipeCount")}</dt>
                      <dd>{number(distribution().recipes)}</dd>
                    </div>
                    <div>
                      <dt>{text()("averageUsage")}</dt>
                      <dd>{number(distribution().average)} %</dd>
                    </div>
                  </dl>
                  <div class="atf-usage-axis-label">{text()("axisRecipes")}</div>
                  <UsagePlot
                    chart={chart()}
                    series={["total"]}
                    label={text()("own") + " · " + data()!.name}
                  />
                  <div class="atf-usage-axis-label atf-usage-axis-percent">{text()("axisPercent")}</div>
                </Show>
              </div>
            )}
          </Show>
        </Show>
      </div>
    </section>
  );
}
