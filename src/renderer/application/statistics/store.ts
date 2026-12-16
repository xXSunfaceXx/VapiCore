import { createEffect, createSignal, on, onCleanup, untrack } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import {
  statisticsSelectionSchema,
  type StatisticsSelection,
  type StatisticsResult,
  type StatisticsPreferences
} from "../../../shared/application/statistics-contract";
import { createVisibilityAwarePoller } from "../../utils/visibility-aware-poller";
import { ApplicationError, unwrap } from "../operation";
import { normalizeBundledLanguage } from "../../../shared/language";
import { statisticsCalendarKey } from "../../../shared/statistics-date-range";
import { statisticsPeriod, type StatisticsPeriodPreset } from "../../../shared/statistics-period";

export function createStatisticsStore(
  bridge: Pick<ProfileBridge, "queryStatistics"> & Partial<Pick<ProfileBridge, "exportStatistics">>,
  options: {
    active: () => boolean;
    enabled?: () => boolean;
    preferences: () => StatisticsPreferences;
    onDates: (selection: StatisticsSelection) => void;
  }
) {
  const [selection, setSelection] = createSignal<StatisticsSelection | null>(null);
  const [periodPreset, setPeriodPreset] = createSignal<StatisticsPeriodPreset>("all");
  const [state, setState] = createStore<{ result: StatisticsResult | null }>({ result: null });
  const result = () => state.result;
  const setResult = (value: StatisticsResult | null) => setState("result", reconcile(value));
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [exporting, setExporting] = createSignal(false);
  const [exportStatus, setExportStatus] = createSignal<"success" | "error" | null>(null);
  let generation = 0;
  let disposed = false;
  let dirty = true;
  let loadedDay: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const enabled = () => options.enabled?.() ?? true;
  const today = statisticsCalendarKey;
  const valid = () => statisticsSelectionSchema.safeParse(selection()).success;
  const key = (value: StatisticsSelection | null) => JSON.stringify(value);
  const poller = createVisibilityAwarePoller({
    intervalMs: 45_000,
    runImmediately: false,
    run: async () => {
      if (disposed || !options.active() || !enabled() || !valid()) return;
      if (!dirty && loadedDay === today()) return;
      const selected = selection()!;
      const version = ++generation;
      const current = () =>
        !disposed &&
        enabled() &&
        options.active() &&
        version === generation &&
        key(selection()) === key(selected);
      if (!result()) setLoading(true);
      setError(null);
      try {
        const value = await unwrap(bridge.queryStatistics(selected));
        if (!current()) return;
        setResult(value);
        dirty = false;
        loadedDay = today();
      } catch (caught) {
        if (current())
          setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
      } finally {
        if (!disposed && version === generation) setLoading(false);
      }
    }
  });
  createEffect(
    on(
      () => [options.active(), enabled()] as const,
      ([active, allowed]) => {
        generation++;
        clearTimeout(timer);
        setLoading(false);
        if (!allowed) {
          setResult({ status: "disabled", reason: "statistics" });
          setError(null);
          setExportStatus(null);
          dirty = true;
          return;
        }
        if (!active) return;
        if (selection() === null) {
          const saved = options.preferences();
          setSelection({ fromDate: saved.fromDate, toDate: saved.toDate });
          setPeriodPreset(saved.fromDate === null && saved.toDate === null ? "all" : "custom");
        }
        if (dirty || loadedDay !== today()) poller.requestRefresh();
      }
    )
  );
  onCleanup(() => {
    disposed = true;
    generation++;
    clearTimeout(timer);
    poller.stop();
  });
  const changeDates = (next: StatisticsSelection, preset?: StatisticsPeriodPreset) => {
    const previous = selection();
    generation++;
    dirty = true;
    if (preset) setPeriodPreset(preset);
    else if (next.fromDate !== previous?.fromDate || next.toDate !== previous?.toDate)
      setPeriodPreset(next.fromDate === null && next.toDate === null ? "all" : "custom");
    setSelection({ ...previous, ...next });
    setError(null);
    setLoading(false);
    clearTimeout(timer);
    if (!valid()) return;
    options.onDates({ fromDate: next.fromDate, toDate: next.toDate });
    timer = setTimeout(() => untrack(() => poller.requestRefresh()), 120);
  };
  return {
    selection,
    periodPreset,
    changePeriodPreset: (preset: StatisticsPeriodPreset) => {
      if (preset === "custom") {
        const selected = selection();
        const current = result();
        if (selected && current?.status === "ready")
          changeDates(
            {
              ...selected,
              fromDate: selected.fromDate ?? current.query.fromDate,
              toDate: selected.toDate ?? current.query.toDate
            },
            preset
          );
        else setPeriodPreset(preset);
        return;
      }
      changeDates(
        {
          ...selection(),
          ...(preset === "all" ? { fromDate: null, toDate: null } : statisticsPeriod(preset))
        },
        preset
      );
    },
    result,
    loading,
    error,
    valid,
    exporting,
    exportStatus,
    exportCsv: async (language: string) => {
      if (!bridge.exportStatistics || exporting() || !valid() || !enabled() || !options.active()) return;
      const version = generation;
      setExporting(true);
      setExportStatus(null);
      try {
        const saved = await unwrap(
          bridge.exportStatistics({ selection: selection()!, language: normalizeBundledLanguage(language) })
        );
        if (!disposed && options.active() && version === generation && saved) setExportStatus("success");
      } catch {
        if (!disposed && options.active() && version === generation) setExportStatus("error");
      } finally {
        if (!disposed) setExporting(false);
      }
    },
    ready: () => {
      const value = result();
      return value?.status === "ready" ? value : null;
    },
    refresh: () => {
      generation++;
      dirty = true;
      if (options.active() && enabled()) poller.requestRefresh();
    },
    changeDates
  };
}
export type StatisticsStore = ReturnType<typeof createStatisticsStore>;
