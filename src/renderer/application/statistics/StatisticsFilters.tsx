import { europeanDateLocale } from "../../../shared/language";
import { For, Show } from "solid-js";
import type { Language } from "../../labels";
import type { StatisticsPreferences } from "../../../shared/application/statistics-contract";
import type { StatisticsStore } from "./store";
import { consumptionMeta } from "./model";
import { createSelectBinding } from "../../components/createSelectBinding";
import type { StatisticsText } from "./text";

export function StatisticsFilters(props: {
  store: StatisticsStore;
  preferences: StatisticsPreferences;
  language: Language;
  text: StatisticsText;
  onPreferences: (next: StatisticsPreferences) => void;
}) {
  const range = () => props.store.selection() ?? { fromDate: null, toDate: null };
  const disabled = () => props.store.result()?.status === "disabled";
  const periods = ["all", "month", "30days", "year", "custom"] as const;
  const periodBinding = createSelectBinding(
    () => props.store.periodPreset(),
    () => periods
  );
  return (
    <div class="statistics-filters">
      <section>
        <h3>{props.text("period")}</h3>
        <select
          ref={periodBinding}
          name="statistics-period"
          aria-label={props.text("period")}
          disabled={disabled()}
          onChange={(event) =>
            props.store.changePeriodPreset(event.currentTarget.value as (typeof periods)[number])
          }
        >
          <For each={periods}>
            {(key) => <option value={key}>{props.text(key === "30days" ? "last30Days" : key)}</option>}
          </For>
        </select>
        <Show when={props.store.periodPreset() === "custom"}>
          <label>
            {props.text("from")}
            <input
              type="date"
              lang={europeanDateLocale(props.language)}
              name="statistics-from"
              value={range().fromDate ?? ""}
              max={range().toDate ?? undefined}
              disabled={disabled()}
              aria-invalid={!props.store.valid()}
              onInput={(event) =>
                props.store.changeDates({ ...range(), fromDate: event.currentTarget.value || null })
              }
            />
          </label>
          <label>
            {props.text("to")}
            <input
              type="date"
              lang={europeanDateLocale(props.language)}
              name="statistics-to"
              value={range().toDate ?? ""}
              min={range().fromDate ?? undefined}
              max={props.store.ready()?.dataset.maxDate}
              disabled={disabled()}
              aria-invalid={!props.store.valid()}
              onInput={(event) =>
                props.store.changeDates({ ...range(), toDate: event.currentTarget.value || null })
              }
            />
          </label>
        </Show>
        <p class="field-hint">{props.text("localPeriods")}</p>
      </section>
      <section>
        <h3>{props.text("consumptionTitle")}</h3>
        <For each={consumptionMeta(props.text)}>
          {(entry) => (
            <label class="statistics-switch">
              <input
                type="checkbox"
                role="switch"
                name={`statistics-line-${entry.key}`}
                checked={props.preferences.consumption[entry.key]}
                disabled={disabled()}
                onChange={(event) =>
                  props.onPreferences({
                    ...props.preferences,
                    consumption: {
                      ...props.preferences.consumption,
                      [entry.key]: event.currentTarget.checked
                    }
                  })
                }
              />
              <span>{entry.label}</span>
            </label>
          )}
        </For>
      </section>
    </div>
  );
}
