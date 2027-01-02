import { createMemo } from "solid-js";
import type { MissingFlavor } from "../../../shared/application/recipe-remix-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { formatDecimal } from "../../format-number";
import type { LabelKey, Language } from "../../labels";
import type { WorkflowText } from "../text";

export function MissingFlavors(props: {
  rows: MissingFlavor[];
  busy: boolean;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
}) {
  const title = () => props.workflow("ui.recipeMix.missingFlavors");
  const volume = (ml: number | null) => (ml === null ? "–" : `${formatDecimal(ml, props.language, 6)} ml`);
  const columns = createMemo<TableColumn<MissingFlavor>[]>(() => [
    {
      id: "name",
      label: props.workflow("labels.typeColor.Flavor"),
      weight: 50,
      minWidth: 90,
      value: (row) => [row.manufacturer, row.name].filter(Boolean).join(" · ")
    },
    {
      id: "stock",
      label: props.workflow("ui.liquids.stock"),
      weight: 25,
      width: 70,
      value: (row) => (row.catalog ? props.workflow("calculatorFromCatalog") : volume(row.availableMl)),
      content: (row) =>
        row.catalog ? (
          <span title={props.workflow("calculatorFromCatalog")}>ATF</span>
        ) : (
          volume(row.availableMl)
        ),
      sortValue: (row) => row.availableMl ?? ""
    },
    {
      id: "shortfall",
      label: props.workflow("ui.recipeMix.shortfall"),
      weight: 25,
      width: 70,
      value: (row) => volume(row.shortfallMl),
      sortValue: (row) => row.shortfallMl ?? ""
    }
  ]);
  return (
    <section class="recipe-missing-flavors" aria-busy={props.busy}>
      <h3>{title()}</h3>
      <DataTable
        fitColumnHeaders
        label={title()}
        tableKey="recipe-missing-flavors"
        rows={props.rows}
        columns={columns()}
        rowId={(row) => row.ingredientId}
        language={props.language}
        text={props.text}
      />
    </section>
  );
}
