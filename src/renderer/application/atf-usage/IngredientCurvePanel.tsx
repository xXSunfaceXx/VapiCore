import { Show, createSignal, createMemo, onCleanup, onMount } from "solid-js";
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

export function IngredientCurvePanel(props: {
  bridge: Pick<
    ProfileBridge,
    "getIngredientCurve" | "setIngredientCurve" | "loadAtfUsage" | "cancelAtfUsage"
  >;
  ingredientId: string;
  language: Language;
  onUpdated: () => void;
}) {
  const [data, setData] = createSignal<IngredientCurveResult>();
  const [tab, setTab] = createSignal<"local" | "atf">("atf");
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const text = () => atfUsageText(props.language);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const load = async (enabled?: boolean) => {
    if (busy() || disposed) return;
    setBusy(true);
    setFailed(false);
    try {
      if (enabled !== undefined)
        await unwrap(props.bridge.setIngredientCurve({ id: props.ingredientId, enabled }));
      if (disposed) return;
      const result = await unwrap(props.bridge.getIngredientCurve({ id: props.ingredientId }));
      if (!disposed) {
        setData(result);
        setTab(enabled === true || !result.hasAtf ? "local" : "atf");
      }
    } catch {
      if (!disposed) setFailed(true);
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  onMount(() => void load());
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
      <Show when={busy() && !data()}>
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
      <Show when={data()}>
        {(entry) => (
          <>
            <label class="ingredient-curve-switch">
              <input
                type="checkbox"
                role="switch"
                checked={entry().enabled}
                disabled={busy()}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  event.currentTarget.checked = entry().enabled;
                  void load(enabled);
                }}
              />
              <span>{text()("enableOwn")}</span>
            </label>
            <Show when={entry().enabled && entry().hasAtf}>
              <div class="ingredient-curve-tabs" role="group" aria-label={text()("title")}>
                <button type="button" aria-pressed={tab() === "local"} onClick={() => setTab("local")}>
                  {text()("own")}
                </button>
                <button type="button" aria-pressed={tab() === "atf"} onClick={() => setTab("atf")}>
                  {text()("atfTab")}
                </button>
              </div>
            </Show>
            <Show when={entry().hasAtf && tab() === "atf"}>
              <AtfUsagePanel
                bridge={props.bridge}
                ingredientId={props.ingredientId}
                language={props.language}
                onUpdated={props.onUpdated}
              />
            </Show>
            <Show when={tab() === "local" && entry().distribution}>
              {(distribution) => (
                <div class="atf-usage">
                  <header class="atf-usage-heading">
                    <h3>{entry().name}</h3>
                    <p>{entry().manufacturer}</p>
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
                      label={text()("own") + " · " + entry().name}
                    />
                    <div class="atf-usage-axis-label atf-usage-axis-percent">{text()("axisPercent")}</div>
                  </Show>
                </div>
              )}
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
