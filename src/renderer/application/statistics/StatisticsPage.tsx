import { formatDate } from "../../format-date";
import { currencyCodes } from "../../../shared/currency";
import { createMemo, createSignal, For, Show } from "solid-js";
import { messages, type Language } from "../../labels";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { MONEY_MICROS_PER_UNIT } from "../../../shared/domain/money/fixed-point";
import type { StatisticsPreferences } from "../../../shared/application/statistics-contract";
import type { StatisticsStore } from "./store";
import { hasStatisticsHistory, statisticsPresentation } from "./model";
import type { StatisticsText } from "./text";
import type { WorkflowText } from "../text";
import { StatisticsChart } from "./StatisticsChart";
import { StatisticsOverview, statisticsCostLabel } from "./StatisticsOverview";
import { StatisticsRankings } from "./StatisticsRankings";
import { StatisticsSection } from "./StatisticsSection";
import { createSelectBinding } from "../../components/createSelectBinding";
import { MultiSelect } from "../../components/MultiSelect";
import "./statistics.css";

function StatisticsCurrency(props: {
  value: string;
  label: string;
  disabled: boolean;
  onChange: (currency: (typeof currencyCodes)[number]) => void;
}) {
  const binding = createSelectBinding(
    () => props.value,
    () => currencyCodes
  );
  return (
    <select
      ref={binding}
      aria-label={props.label}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.currentTarget.value as (typeof currencyCodes)[number])}
    >
      <For each={currencyCodes}>{(currency) => <option value={currency}>{currency}</option>}</For>
    </select>
  );
}

export function StatisticsPage(props: {
  store: StatisticsStore;
  preferences: StatisticsPreferences;
  language: Language;
  title: string;
  text: StatisticsText;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  blocked: boolean;
  onFilters: () => void;
  onSettings: () => void;
  settingsLabel: string;
  onPreferences: (next: StatisticsPreferences) => void;
}) {
  const [table, setTable] = createSignal(false);
  const selection = () => props.store.selection() ?? { fromDate: null, toDate: null };
  const view = createMemo(() =>
    statisticsPresentation(props.store.ready(), props.preferences, props.language, props.text)
  );
  const unavailable = () => {
    const result = props.store.result();
    return result?.status === "disabled" ? result.reason : null;
  };
  return (
    <section class="statistics-page" aria-label={props.title}>
      <header class="statistics-header">
        <button
          type="button"
          class="icon-button"
          data-statistics-filters
          disabled={props.blocked || unavailable() !== null}
          aria-label={`${props.text("period")} / ${props.text("lines")}`}
          title={`${props.text("period")} / ${props.text("lines")}`}
          onClick={() => props.onFilters()}
        >
          <Icon name="columns" />
        </button>
      </header>
      <Show when={props.store.loading()}>
        <StatusMessage source="statistics-loading" active level="info">
          {props.text("loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error()}>
        <StatusMessage
          source="statistics-error"
          level="error"
          actions={[{ id: "retry", label: props.workflow("ui.common.retry"), run: props.store.refresh }]}
        >
          {props.text("errorLoadFailed")}
        </StatusMessage>
      </Show>
      <Show when={props.store.exportStatus()}>
        <StatusMessage
          source="statistics-export"
          level={props.store.exportStatus() === "success" ? "success" : "error"}
        >
          {props.text(props.store.exportStatus() === "success" ? "exported" : "exportFailed")}
        </StatusMessage>
      </Show>
      <Show when={unavailable()}>
        <div class="statistics-notice" data-statistics-disabled>
          <p>{props.text("statisticsDisabled")}</p>
          <button type="button" disabled={props.blocked} onClick={() => props.onSettings()}>
            {props.settingsLabel}
          </button>
        </div>
      </Show>
      <Show when={!props.store.valid() && props.store.selection()}>
        <StatusMessage source="statistics-invalid" level="error">
          {props.text("invalidDateRange")}
        </StatusMessage>
      </Show>
      <Show when={props.store.ready()}>
        <div class="statistics-toolbar">
          <StatisticsCurrency
            value={props.store.ready()!.currency}
            label={props.text("currency")}
            disabled={props.blocked}
            onChange={(currency) =>
              props.store.changeDates({
                ...selection(),
                currency
              })
            }
          />
          <div class="statistics-button-group">
            <button type="button" aria-pressed={!table()} onClick={() => setTable(false)}>
              {props.text("charts")}
            </button>
            <button type="button" aria-pressed={table()} onClick={() => setTable(true)}>
              {props.text("tables")}
            </button>
          </div>
          <button
            type="button"
            class="statistics-export"
            disabled={props.blocked || props.store.exporting() || !props.store.valid()}
            onClick={() => void props.store.exportCsv(props.language)}
          >
            <Icon name="export" />
            {props.text("exportCsv")}
          </button>
        </div>
        <p class="statistics-period">
          {props.text("period")}: {formatDate(props.store.ready()!.query.fromDate, props.language)} ·{" "}
          {formatDate(props.store.ready()!.query.toDate, props.language)}
        </p>
        <p class="statistics-explanation">{props.text("localPeriods")}</p>
        <Show when={!props.store.error() && !hasStatisticsHistory(props.store.ready()!)}>
          <p class="statistics-notice" data-statistics-empty>
            {props.text("noStatistics")}
          </p>
        </Show>
        <div class="statistics-grid-layout">
          <StatisticsSection name="overview" title={props.text("overview")}>
            <StatisticsOverview
              result={props.store.ready()!}
              text={props.text}
              language={props.language}
              volume={view().volume}
              money={view().money}
            />
          </StatisticsSection>
          <StatisticsSection name="consumption" title={props.text("consumptionTitle")} initiallyOpen>
            <p class="statistics-explanation">{props.text("consumptionExplanation")}</p>
            <Show when={view().hasConsumption} fallback={<p>{props.text("noConsumption")}</p>}>
              <StatisticsChart
                labels={view().labels}
                series={view().consumptionChoices}
                mode="stacked"
                table={table()}
                hidden={Object.entries(props.preferences.consumption)
                  .filter(([, enabled]) => !enabled)
                  .map(([key]) => key)}
                onToggle={(key) =>
                  props.onPreferences({
                    ...props.preferences,
                    consumption: {
                      ...props.preferences.consumption,
                      [key]: !props.preferences.consumption[key as keyof StatisticsPreferences["consumption"]]
                    }
                  })
                }
                label={props.text("ariaConsumption")}
                language={props.language}
                text={props.text}
                format={view().volume}
              />
            </Show>
          </StatisticsSection>
          <StatisticsSection name="premix" title={props.text("premixConsumptionTitle")}>
            <div class="statistics-section-heading">
              <MultiSelect
                label={props.text("choosePremixes")}
                searchLabel={messages[props.language].search}
                allLabel={props.text("allPremixes")}
                emptyLabel={props.text("noRows")}
                noneLabel={props.text("choosePremixes")}
                options={view().premixChoices.map((row) => ({
                  id: row.key,
                  label: row.label,
                  color: row.color
                }))}
                menuClass="statistics-series-menu"
                selected={view()
                  .premixChoices.filter((row) => !props.preferences.hiddenPremixes.includes(row.key))
                  .map((row) => row.key)}
                onChange={(selected) =>
                  props.onPreferences({
                    ...props.preferences,
                    hiddenPremixes: [
                      ...props.preferences.hiddenPremixes.filter(
                        (id) => !view().premixChoices.some((row) => row.key === id)
                      ),
                      ...view()
                        .premixChoices.filter((row) => !selected.includes(row.key))
                        .map((row) => row.key)
                    ]
                  })
                }
                mount={props.mount}
                disabled={props.blocked}
              />
            </div>
            <p class="statistics-explanation">{props.text("premixExplanation")}</p>
            <Show when={view().hasPremix} fallback={<p>{props.text("noPremixConsumption")}</p>}>
              <StatisticsChart
                labels={view().labels}
                series={view().premixChoices}
                table={table()}
                hidden={props.preferences.hiddenPremixes}
                showLegend={false}
                label={props.text("ariaPremixConsumption")}
                language={props.language}
                text={props.text}
                format={view().volume}
              />
            </Show>
          </StatisticsSection>
          <StatisticsSection name="costs" title={props.text("costsTitle")} class="statistics-cost">
            <div class="statistics-metrics statistics-money-metrics">
              <div class="statistics-metric">
                <span>{props.text("purchases")}</span>
                <strong>
                  {statisticsCostLabel(
                    props.store.ready()!.analysis.summary.purchases,
                    view().money,
                    props.text
                  )}
                </strong>
              </div>
              <div class="statistics-metric">
                <span>{props.text("mixingCost")}</span>
                <strong>
                  {statisticsCostLabel(
                    props.store.ready()!.analysis.summary.mixing,
                    view().money,
                    props.text
                  )}
                </strong>
              </div>
              <div class="statistics-metric">
                <span>{props.text("stockValue")}</span>
                <strong>
                  {statisticsCostLabel(
                    props.store.ready()!.analysis.stock.costs,
                    (value) =>
                      new Intl.NumberFormat(props.language, {
                        style: "currency",
                        currency: props.store.ready()!.analysis.stock.currency
                      }).format(value / MONEY_MICROS_PER_UNIT),
                    props.text
                  )}
                </strong>
              </div>
            </div>
            <p class="statistics-explanation">{props.text("purchaseHint")}</p>
            <p class="statistics-explanation">
              {props.text("stockHint", {
                date: props.store.ready()!.analysis.stock.asOf,
                currency: props.store.ready()!.analysis.stock.currency
              })}
            </p>
            <Show when={props.store.ready()!.analysis.stock.costs.unknownCount > 0}>
              <p class="statistics-explanation">
                {props.text("unknownCount", {
                  count: String(props.store.ready()!.analysis.stock.costs.unknownCount)
                })}
              </p>
            </Show>
            <p class="statistics-explanation">
              {props.text("costExplanation", { currency: props.store.ready()!.currency })}
            </p>
            <Show when={view().incomplete}>
              <p class="statistics-explanation">{props.text("incompleteCosts")}</p>
            </Show>
            <Show when={view().hasCosts} fallback={<p>{props.text("noCostData")}</p>}>
              <StatisticsChart
                labels={view().costLabels}
                series={view().costChoices}
                mode="bar"
                table={table()}
                label={props.text("ariaCost")}
                language={props.language}
                text={props.text}
                format={view().money}
                minimum={MONEY_MICROS_PER_UNIT}
              />
            </Show>
          </StatisticsSection>
          <StatisticsRankings
            result={props.store.ready()!}
            text={props.text}
            language={props.language}
            table={table()}
            ingredientId={selection().ingredientId ?? null}
            onIngredient={(ingredientId) => props.store.changeDates({ ...selection(), ingredientId })}
            volume={view().volume}
            money={view().money}
            workflow={props.workflow}
            mount={props.mount}
            blocked={props.blocked}
          />
        </div>
      </Show>
    </section>
  );
}
