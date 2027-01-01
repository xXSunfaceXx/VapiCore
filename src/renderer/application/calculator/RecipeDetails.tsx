import { createMemo, Show } from "solid-js";
import { RichNoteView } from "../../components/RichNote";
import { BatchDetails } from "../labels/batches";
import type { LabelEntry } from "../labels/entry";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { IngredientRow, RecipeDetail } from "../../../shared/types";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { formatCalculation, formatDecimal, formatMass, formatVolume } from "../../format-number";
import type { MassRounding, MassUnit } from "../../../shared/application/workspace-contract";
import { DEFAULT_MASS_UNIT } from "../../../shared/constants";
import type { LabelKey, Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { typeColorStyle } from "../colors/presentation";
import { OwnerPackageOverview } from "../packages/OwnerPackageOverview";
import type { WorkflowText } from "../text";
import { recipeDetails, type RecipeDetailsRow } from "./recipe-details";

export function RecipeDetails(props: {
  onLabel?: (entry: LabelEntry) => void;
  bridge: Pick<ProfileBridge, "getPackageContext">;
  packageManagementEnabled: boolean;
  recipe?: RecipeDetail;
  ingredients: readonly IngredientRow[];
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  language: Language;
  massUnit?: MassUnit;
  massRounding?: MassRounding;
}) {
  const details = createMemo(() => recipeDetails(props.recipe, props.ingredients));
  const massUnit = () => props.massUnit ?? DEFAULT_MASS_UNIT;
  const weight = (grams: number | null) =>
    grams === null ? "—" : formatMass(grams, props.language, massUnit(), props.massRounding);
  const volume = (milliliters: number | null) =>
    milliliters === null ? "—" : formatVolume(milliliters, props.language, props.massRounding);
  const number = (value: number | null, precision = 2) =>
    value === null
      ? "—"
      : precision === 2
        ? formatCalculation(value, props.language)
        : formatDecimal(value, props.language, precision, Number.isInteger(value) ? 0 : 2);
  const kindLabel = (row: RecipeDetailsRow) =>
    props.workflow(row.kind ? `labels.typeColor.${row.kind}` : "ui.table.ingredient");
  const columns = createMemo<TableColumn<RecipeDetailsRow>[]>(() => [
    {
      id: "type",
      label: props.workflow("ui.table.type"),
      weight: 12,
      width: 76,
      value: kindLabel,
      content: (row) => <span style={row.kind ? typeColorStyle(row.kind) : undefined}>{kindLabel(row)}</span>
    },
    {
      id: "name",
      label: props.workflow("ui.table.aroma"),
      weight: 29,
      minWidth: 100,
      value: (row) => row.name || props.workflow("ui.common.unknown")
    },
    {
      id: "manufacturer",
      label: props.workflow("ui.table.manufacturer"),
      weight: 17,
      minWidth: 76,
      value: (row) => row.manufacturer || props.workflow("ui.common.unknown")
    },
    {
      id: "percent",
      label: "%",
      weight: 14,
      width: 60,
      value: (row) => `${number(row.percent)} %`,
      title: (row) => `${number(row.percent, 10)} %`,
      sortValue: (row) => row.percent
    },
    {
      id: "ml",
      label: "ml",
      weight: 14,
      width: 60,
      value: (row) => volume(row.ml),
      title: (row) =>
        row.ml === null
          ? "—"
          : `${!props.massRounding || props.massRounding === "exact" ? number(row.ml, 6) : volume(row.ml)} ml`,
      sortValue: (row) => row.ml ?? -1
    },
    {
      id: "grams",
      get label() {
        return massUnit();
      },
      weight: 14,
      width: 60,
      value: (row) => weight(row.grams),
      title: (row) => (row.grams === null ? "—" : `${weight(row.grams)} ${massUnit()}`),
      sortValue: (row) => row.grams ?? -1
    }
  ]);
  return (
    <section class="recipe-details">
      <Show when={details().incomplete}>
        <StatusMessage source="recipe-details-incomplete" level="error">
          {props.workflow("status.recipePayloadIncomplete")}
        </StatusMessage>
      </Show>
      <h2>{props.recipe?.recipe.name}</h2>
      <Show when={props.recipe?.recipe.is_premix === 1}>
        <BatchDetails
          owner={{ kind: "premix", id: props.recipe!.recipe.id }}
          batches={props.recipe?.recipe.production_batches}
          language={props.language}
          onLabel={props.onLabel}
        />
      </Show>
      <DataTable
        fitColumnHeaders
        label={props.workflow("ui.recipe.ingredientsUsed")}
        rows={details().rows}
        columns={columns()}
        rowId={(row) => row.id}
        language={props.language}
        text={props.text}
        emptyText={props.workflow("ui.recipe.detailsNoFlavors")}
        summary={details().rows.length ? { percent: `${number(details().totalPercent)} %` } : undefined}
        summaryLabel={props.workflow("ui.recipe.totalFlavorPercent")}
      />
      <Show when={props.packageManagementEnabled && props.recipe?.recipe.is_premix === 1}>
        <OwnerPackageOverview
          bridge={props.bridge}
          owner={{ group: "premixes", id: props.recipe!.recipe.id }}
          text={props.text}
          workflow={props.workflow}
          language={props.language}
        />
      </Show>
      <Show when={props.recipe?.recipe.notes}>
        <h3>{props.workflow("ui.recipe.notesLabel")}</h3>
        <RichNoteView class="detail-notes" value={props.recipe?.recipe.notes ?? ""} />
      </Show>
    </section>
  );
}
