import { batch, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import {
  baseMixCommandSchema,
  MAX_BASE_MIX_ROWS,
  type BaseMixContext,
  type BaseMixCommand,
  type BaseMixResult
} from "../../../shared/application/base-mix-contract";
import { calculateBaseMix, type BaseMixCalculation } from "../../../shared/application/base-mix-calculation";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
import {
  baseSpec,
  newBaseRow,
  initialBaseRows,
  editBaseCarrier,
  type BaseMixDraft,
  type BaseRowDraft
} from "./model";
import type { IngredientRow } from "../../../shared/types";
import {
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
export function createBaseMixStore(
  bridge: ProfileBridge,
  initial: BaseMixDraft | (() => BaseMixDraft),
  refreshLists: () => Promise<unknown>,
  defaults: () => CalculatorDefaults = defaultCalculatorDefaults
) {
  const operation = createOperation();
  const initialDraft = untrack(() => (typeof initial === "function" ? initial() : initial));
  let initialized = typeof initial !== "function";
  const [context, setContext] = createSignal<BaseMixContext | null>(null);
  const [draft, setDraft] = createSignal(initialDraft);
  const [baseline, setBaseline] = createSignal(JSON.stringify(initialDraft));
  const [pending, setPending] = createSignal<BaseMixCommand | null>(null);
  const [completed, setCompleted] = createSignal<BaseMixResult | null>(null);
  const [completedPreview, setCompletedPreview] = createSignal<BaseMixCalculation | null>(null);
  const [needsRefresh, setNeedsRefresh] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const spec = createMemo(() => baseSpec(draft()));
  const preview = createMemo(() =>
    completed() ? completedPreview() : spec() && context() ? calculateBaseMix(spec()!, context()!) : null
  );
  const candidate = createMemo(() =>
    baseMixCommandSchema.safeParse({
      operationId: "00000000-0000-4000-8000-000000000001",
      revision: context()?.revision,
      name: draft().name,
      manufacturer: draft().manufacturer,
      ...(draft().categories === null ? {} : { categories: draft().categories }),
      ...(draft().tags === null ? {} : { tags: draft().tags }),
      spec: spec()
    })
  );
  const existingOutput = createMemo(() => {
    const key = (value: string) => value.trim().normalize("NFC").toLocaleLowerCase("en-US");
    const matches = (context()?.ingredients ?? []).filter(
      (row) => key(row.name) === key(draft().name) && key(row.manufacturer) === key(draft().manufacturer)
    );
    return matches.length === 1 ? matches[0] : undefined;
  });
  const outputTags = createMemo(() => draft().tags ?? existingOutput()?.tags_csv ?? "");
  const outputCategories = createMemo(() => {
    if (draft().categories !== null) return draft().categories!;
    const existing = existingOutput();
    if (existing) return (existing.categories_csv ?? "").split(",").filter(Boolean);
    const result = preview();
    if (!result?.ok) return [];
    const id = result.nicotine > 0 ? "nikotin" : "pgvg";
    return context()?.categories.entries.some((entry) => entry.id === id) ? [id] : [];
  });
  const locked = () => operation.busy() || pending() !== null;
  const load = async () => {
    if (!initialized && typeof initial === "function") {
      const value = untrack(initial);
      batch(() => {
        setDraft(value);
        setBaseline(JSON.stringify(value));
      });
      initialized = true;
    }
    const value = await unwrap(bridge.getBaseMixContext());
    if (!disposed) setContext(value);
  };
  const update = (patch: Partial<BaseMixDraft>) => {
    if (locked() || disposed) return;
    if (patch.fromStock && !context()) return;
    batch(() => {
      setDraft((previous) => editBaseCarrier(previous, patch));
      setCompleted(null);
      operation.clearError();
    });
  };
  const canSave = () =>
    !operation.busy() &&
    (pending() !== null ||
      (!completed() && !needsRefresh() && preview()?.ok === true && candidate().success));
  const refresh = async () => {
    if (locked() || disposed) return;
    await operation.runAction(async () => {
      setNeedsRefresh(true);
      await load();
      await refreshLists();
      if (!disposed) setNeedsRefresh(false);
    });
  };
  return {
    context,
    draft,
    preview,
    outputCategories,
    outputTags,
    completed,
    pending,
    needsRefresh,
    locked,
    canSave,
    busy: operation.busy,
    error: operation.error,
    dirty: () => Boolean(pending()) || JSON.stringify(draft()) !== baseline(),
    update,
    updateRow: (id: string, patch: Partial<BaseRowDraft>) =>
      update({
        rows: draft().rows.map((row) =>
          row.id !== id
            ? row
            : patch.type !== undefined && patch.type !== row.type
              ? { ...newBaseRow(patch.type, id, defaults()), amountMl: row.amountMl }
              : editBaseCarrier(row, patch)
        )
      }),
    selectSource: (id: string, ingredient: IngredientRow | null) => {
      if (locked() || !draft().fromStock) return;
      if (!ingredient) {
        update({ rows: draft().rows.map((row) => (row.id === id ? { ...row, ingredientId: "" } : row)) });
        return;
      }
      const source = context()?.ingredients.find((row) => row.id === ingredient.id);
      if (!source || !["Nicotine", "Other", "PG", "VG"].includes(source.kind)) return;
      const type = source.kind === "Other" ? "VPG" : (source.kind as "Nicotine" | "PG" | "VG");
      update({
        rows: draft().rows.map((row) =>
          row.id === id
            ? {
                ...row,
                type,
                ingredientId: source.id,
                nicotine: String(source.nic_strength_mg_ml ?? 0),
                pg: String(source.pg_pct),
                vg: String(source.vg_pct)
              }
            : row
        )
      });
    },
    add: () => {
      if (locked() || draft().rows.length >= MAX_BASE_MIX_ROWS) return null;
      const row = newBaseRow("", crypto.randomUUID(), defaults());
      update({ rows: [...draft().rows, row] });
      return row.id;
    },
    remove: (id: string) => {
      if (draft().rows.length > 1) update({ rows: draft().rows.filter((row) => row.id !== id) });
    },
    reset: () => {
      if (locked() || disposed) return;
      const value =
        typeof initial === "function"
          ? untrack(initial)
          : { ...initialDraft, rows: initialBaseRows(defaults()) };
      batch(() => {
        setDraft(value);
        setBaseline(JSON.stringify(value));
        setCompleted(null);
        operation.clearError();
      });
      void refresh();
    },
    load: async () => {
      if (locked() || disposed) return;
      if (needsRefresh()) return refresh();
      await operation.runAction(async () => {
        try {
          await load();
        } catch (error) {
          setNeedsRefresh(true);
          throw error;
        }
      });
    },
    refresh,
    save: async (onSaved?: () => void) => {
      if (!canSave() || disposed) return;
      const parsed = candidate();
      const command =
        pending() ?? (parsed.success ? { ...parsed.data, operationId: crypto.randomUUID() } : null);
      if (!command) return;
      await operation.runAction(async () => {
        setPending(command);
        try {
          const result = await unwrap(bridge.commitBaseMix(command));
          if (disposed) return;
          setPending(null);
          setCompletedPreview(preview());
          setCompleted(result);
          onSaved?.();
          setBaseline(JSON.stringify(draft()));
        } catch (error) {
          if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
            setPending(null);
            setNeedsRefresh(true);
          }
          throw error;
        }
        setNeedsRefresh(true);
        await load();
        await refreshLists();
        if (!disposed) setNeedsRefresh(false);
      });
    }
  };
}

export type BaseMixStore = ReturnType<typeof createBaseMixStore>;
