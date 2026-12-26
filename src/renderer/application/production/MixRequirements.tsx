import { createEffect, createMemo, Show } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { PremixMixComponent, PremixMixPreview, IngredientKind } from "../../../shared/types";
import type { MassRounding, MassUnit } from "../../../shared/application/workspace-contract";
import { DEFAULT_MASS_UNIT } from "../../../shared/constants";
import type { LabelKey, Language } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { formatCalculation, formatMass, formatMoney, formatVolume } from "../../format-number";
import { typeColorStyle } from "../colors/presentation";
import type { WorkflowText } from "../text";

type MixRow = Omit<PremixMixComponent, "key" | "grams"> & {
  key: string;
  grams: number | null;
  kind: IngredientKind;
  concentrate?: boolean;
};
type Totals = Pick<
  PremixMixPreview,
  | "targetMl"
  | "errors"
  | "achievedPgPct"
  | "achievedVgPct"
  | "achievedNicMgMl"
  | "costComplete"
  | "costMicros"
  | "currency"
> & { stockAfterMl?: number; totalGrams: number | null };
export function MixRequirements(props: {
  preview: Totals | null;
  rows: MixRow[];
  busy: boolean;
  tableKey: string;
  massUnit?: MassUnit;
  massRounding?: MassRounding;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
}) {
  const massUnit = () => props.massUnit ?? DEFAULT_MASS_UNIT;
  const weight = (grams: number | null) =>
    grams === null ? "–" : formatMass(grams, props.language, massUnit(), props.massRounding);
  const volume = (ml: number) => formatVolume(ml, props.language, props.massRounding);
  const format = (value: number) => formatCalculation(value, props.language);
  const invalid = () => Boolean(props.preview?.errors.length);
  const [rows, setRows] = createStore<MixRow[]>([]);
  createEffect(() =>
    setRows(reconcile(invalid() ? [] : props.rows.map((row) => ({ ...row })), { key: "key" }))
  );
  const typeLabel = (row: MixRow) =>
    row.concentrate
      ? props.workflow("ui.recipe.premixTitle")
      : props.workflow(`labels.typeColor.${row.kind}`);
  const columns = createMemo<TableColumn<MixRow>[]>(() => [
    {
      id: "type",
      label: props.workflow("ui.table.type"),
      weight: 17,
      width: 76,
      value: (row) => typeLabel(row),
      content: (row) => <span style={typeColorStyle(row.kind)}>{typeLabel(row)}</span>
    },
    {
      id: "name",
      label: props.workflow("ui.table.ingredient"),
      weight: 38,
      minWidth: 100,
      value: (row) => [row.manufacturer, row.name].filter(Boolean).join(" · ")
    },
    {
      id: "percent",
      label: "%",
      weight: 15,
      width: 60,
      value: (row) => format(row.percent),
      sortValue: (row) => row.percent
    },
    {
      id: "ml",
      label: "ml",
      weight: 15,
      width: 60,
      value: (row) => volume(row.ml),
      sortValue: (row) => row.ml
    },
    {
      id: "grams",
      get label() {
        return massUnit();
      },
      weight: 15,
      width: 60,
      value: (row) => weight(row.grams),
      sortValue: (row) => row.grams ?? ""
    }
  ]);
  return (
    <section class="premix-mix-requirements" aria-busy={props.busy} hidden={invalid()}>
      <h3>{props.workflow("ui.premixMix.preview")}</h3>
      <DataTable
        fitColumnHeaders
        label={props.workflow("ui.premixMix.preview")}
        tableKey={props.tableKey}
        rows={rows}
        columns={columns()}
        rowId={(row) => row.key}
        language={props.language}
        text={props.text}
        summary={
          props.preview && !invalid()
            ? {
                name: props.workflow("ui.table.total"),
                ml: volume(props.preview.targetMl),
                grams: weight(props.preview.totalGrams)
              }
            : undefined
        }
      />
      <Show when={!invalid()}>
        <Show when={props.preview?.totalGrams === null}>
          <p>{props.workflow("ui.recipeMix.unknownWeight")}</p>
        </Show>
        <Show when={props.preview}>
          {(preview) => (
            <dl class="premix-mix-summary">
              <div>
                <dt>PG / VG</dt>
                <dd>
                  {format(preview().achievedPgPct)} / {format(preview().achievedVgPct)}
                </dd>
              </div>
              <div>
                <dt>{props.workflow("labels.typeColor.Nicotine")}</dt>
                <dd>{format(preview().achievedNicMgMl)} mg/ml</dd>
              </div>
              <Show when={props.preview?.stockAfterMl !== undefined}>
                <div>
                  <dt>{props.workflow("ui.premixMix.stockAfter")}</dt>
                  <dd>{format(preview().stockAfterMl!)} ml</dd>
                </div>
              </Show>
              <div>
                <dt>{props.workflow("ui.table.price")}</dt>
                <dd data-mix-cost>
                  {preview().costComplete ? "" : "≥ "}
                  {formatMoney(preview().costMicros / 1_000_000, props.language, preview().currency)}
                </dd>
              </div>
            </dl>
          )}
        </Show>
      </Show>
    </section>
  );
}
