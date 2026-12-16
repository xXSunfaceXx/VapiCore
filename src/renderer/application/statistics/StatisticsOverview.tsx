import { For, Show } from "solid-js";
import type { ReadyStatistics } from "../../../shared/application/statistics-contract";
import type {
  StatisticsMoney,
  StatisticsSummary
} from "../../../shared/application/statistics-analysis-contract";
import type { Language } from "../../labels";
import type { StatisticsText } from "./text";

export function statisticsCostLabel(
  cost: StatisticsMoney,
  format: (n: number) => string,
  text: StatisticsText
) {
  if (!cost.knownCount && cost.unknownCount) return text("unknownCost");
  const label = format(cost.knownMicros);
  return cost.unknownCount ? text("partialCost", { value: label }) : label;
}

export function StatisticsOverview(props: {
  result: ReadyStatistics;
  text: StatisticsText;
  language: Language;
  volume: (n: number) => string;
  money: (n: number) => string;
}) {
  const summary = () => props.result.analysis.summary;
  const number = (n: number) => new Intl.NumberFormat(props.language, { maximumFractionDigits: 1 }).format(n);
  const per100 = (s: StatisticsSummary) =>
    s.pricedLiquidMl > 0
      ? props.money((s.pricedLiquidMicros * 100) / s.pricedLiquidMl)
      : props.text("unknownCost");
  const cards = () => [
    { label: props.text("liquidProduced"), format: (s: StatisticsSummary) => props.volume(s.liquidMl) },
    { label: props.text("premixProduced"), format: (s: StatisticsSummary) => props.volume(s.premixMl) },
    {
      label: props.text("batches"),
      format: (s: StatisticsSummary) => number(s.liquidBatches + s.premixBatches)
    },
    {
      label: props.text("mixingCost"),
      format: (s: StatisticsSummary) => statisticsCostLabel(s.mixing, props.money, props.text)
    },
    { label: props.text("per100"), format: per100 }
  ];
  return (
    <section class="statistics-overview" aria-label={props.text("period")}>
      <div class="statistics-metrics">
        <For each={cards()}>
          {(card) => (
            <div class="statistics-metric">
              <span>{card.label}</span>
              <strong>{card.format(summary())}</strong>
            </div>
          )}
        </For>
      </div>
      <p class="statistics-explanation">
        {props.text("per100Hint", { volume: props.volume(summary().pricedLiquidMl) })}
      </p>
      <Show when={summary().unpricedLiquidBatches > 0}>
        <p class="statistics-explanation">
          {props.text("unknownCount", { count: number(summary().unpricedLiquidBatches) })}
        </p>
      </Show>
      <Show when={summary().untrackedBatches > 0}>
        <p class="statistics-explanation">
          {props.text("untracked", { count: number(summary().untrackedBatches) })}
        </p>
      </Show>
      <Show when={summary().otherCurrencies.length}>
        <p class="statistics-explanation">
          {props.text("otherCurrencies", { currencies: summary().otherCurrencies.join(", ") })}
        </p>
      </Show>
    </section>
  );
}
