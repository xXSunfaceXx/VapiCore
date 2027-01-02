import { SaveButton } from "../../components/SaveButton";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import { NumericInput } from "../../components/NumericInput";
import { RichNoteEditor } from "../../components/RichNote";
import { formatCalculation, formatDecimal, formatMass, formatVolume } from "../../format-number";
import { DecimalInput } from "../../components/DecimalInput";
import { typeColorStyle } from "../colors/presentation";
import { functionColors } from "../../../shared/application/function-colors-contract";
import type { CategoryRecord } from "../../../shared/category-catalog";
import { CategorySelect } from "../../components/CategorySelect";
import { categoryLabel } from "../categories";
import { costLabel } from "./cost";
import { rowTarget, shortageText } from "./feedback";
import { StatusMessage } from "../../status/Status";
import { createMemo, For, Show } from "solid-js";
import type { IngredientRow, StorageContainerRow } from "../../../shared/types";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import {
  DEFAULT_MASS_ROUNDING,
  DEFAULT_MASS_UNIT,
  PG_DENSITY_G_PER_ML,
  VG_DENSITY_G_PER_ML
} from "../../../shared/constants";
import type { LabelKey } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { Icon } from "../../components/Icon";
import { StarRating } from "../../components/StarRating";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import { type TableLayout } from "../../table-layout";
import { errorText, type WorkflowText } from "../text";
import type { CalculatorStore } from "./store";
import { actualCarrier, emptyCalculatorLine, type CalculationRow } from "./model";
import { createCalculatorRowOrder } from "./row-order";
import { RecipeDropdown } from "./RecipeDropdown";
import { IngredientDropdown } from "./IngredientDropdown";
import { ingredientLabel } from "./manufacturer";
import { CatalogWriteStatus } from "../catalog/CatalogStatus";
import { isStashedIngredient } from "../ingredients/model";

export function CalculatorPage(props: {
  store: CalculatorStore;
  productionOpen: boolean;
  ingredients: readonly IngredientRow[];
  storage?: readonly StorageContainerRow[];
  preferences: WorkspacePreferences;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onPreferences: (next: WorkspacePreferences) => void;
  onPickRecipe?: (id: string) => void;
  onHtmlNotes?: () => void;
  pickerDisabled?: boolean;
  categories: readonly CategoryRecord[];
  onSave: (confirm?: () => void) => void;
}) {
  const draft = () => props.store.draft();
  const massUnit = () => props.preferences.massUnit ?? DEFAULT_MASS_UNIT;
  const disabled = () =>
    !props.store.persistence.ready() || props.store.retryPending() || props.store.catalog.blocked();
  const planHint = () => (props.store.planning() ? props.workflow("calculatorPlanOnly") : undefined);
  const ownIngredients = createMemo(() => props.ingredients.filter(isStashedIngredient));
  const input = createMemo(() => draft().input);
  const nicotineTargetInactive = () =>
    input().nicBaseOnlyMode || (input().isPreMix && !input().allowNicInPreMix);
  const updateInput = (change: Partial<ReturnType<typeof input>>) =>
    props.store.update({ ...draft(), input: { ...input(), ...change } });
  const { rows, displayRows, sort, sortIngredients } = createCalculatorRowOrder(() => props.store);
  const ingredientsById = createMemo(() => new Map(props.ingredients.map((item) => [item.id, item])));
  const selectedBounds = createMemo(() => {
    let density = 0;
    let strength = 0;
    for (const row of rows) {
      const ingredient = ingredientsById().get(row.ingredientId);
      if (ingredient) {
        density = Math.max(density, ingredient.density_g_ml);
        strength = Math.max(strength, ingredient.nic_strength_mg_ml ?? 0);
      }
    }
    return { density, strength };
  });
  // Reserve the digits a valid batch can display before a percentage is edited.
  const numberWidths = createMemo(() => {
    const mix = input();
    const volume = Number.isFinite(mix.totalMl) ? Math.max(0, mix.totalMl) : 0;
    const density = Math.max(
      selectedBounds().density,
      mix.pgDensity || PG_DENSITY_G_PER_ML,
      mix.vgDensity || VG_DENSITY_G_PER_ML,
      mix.nicBaseDensity || 0
    );
    const strength = Math.max(selectedBounds().strength, mix.targetNicMgPerMl || 0, mix.nicBaseStrength || 0);
    const digitWidth = (limit: number, decimals: number) =>
      `${formatDecimal(limit, props.preferences.language, decimals, decimals).length}ch`;
    const rounding = props.preferences.massRounding ?? DEFAULT_MASS_ROUNDING;
    const grams = volume * density;
    return {
      "--volume-digits": digitWidth(volume, 2),
      "--mass-digits":
        massUnit() === "mg"
          ? `${formatMass(grams, props.preferences.language, "mg", rounding).length}ch`
          : digitWidth(grams, rounding === "exact" ? 3 : 2),
      "--strength-digits": digitWidth(strength, 2)
    };
  });
  // Content-sized columns ignore manual widths retained from other calculator layouts.
  const layout = () => ({
    ...props.preferences.tableLayouts.calculator,
    weights: {},
    sort: sort()
  });
  const updateLayout = (next: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      tableLayouts: {
        ...props.preferences.tableLayouts,
        calculator: { ...next, sort: null, order: [...next.order], weights: {}, hidden: [...next.hidden] }
      }
    });
  const preview = () => props.store.preview();
  const unavailable = (row?: CalculationRow) =>
    row && row.base !== "pg" && row.base !== "vg" && preview().omitted.has(rowTarget(row));
  const format = (value: number, row?: CalculationRow) =>
    unavailable(row) ? "—" : formatCalculation(value, props.preferences.language);
  const volume = (value: number, row?: CalculationRow) =>
    `${unavailable(row) ? "—" : formatVolume(value, props.preferences.language, props.preferences.massRounding)} ml`;
  const weight = (grams: number, row?: CalculationRow) =>
    `${unavailable(row) ? "—" : formatMass(grams, props.preferences.language, massUnit(), props.preferences.massRounding)} ${massUnit()}`;
  const percentage = (value: number, row?: CalculationRow) => `${format(value, row)} %`;
  const quantitySummary = (value: string) => <CalculatorQuantity text={value} />;
  const editablePercent = (row: CalculationRow) => {
    if (row.base === "pg") return input().targetPgPct;
    if (row.base === "vg") return input().targetVgPct;
    return row.percent;
  };
  const updatePercent = (row: CalculationRow, value: number) => {
    if (row.base === "pg") updateInput({ targetPgPct: value, targetVgPct: 100 - value });
    else if (row.base === "vg") updateInput({ targetVgPct: value, targetPgPct: 100 - value });
    else
      props.store.update({
        ...draft(),
        lines: draft().lines.map((line) => (line.id === row.id ? { ...line, percent: value } : line))
      });
  };
  const shortage = (row: CalculationRow) =>
    props.store.attempted() &&
    props.store
      .shortages()
      .some((item) =>
        item.ingredientId ? item.ingredientId === row.ingredientId : item.requirementKey === row.id
      );
  const invalid = (target: string) =>
    props.store.visibleIssues().some((issue) => issue.targets.includes(target));
  const dismissNameValidation = (event: FocusEvent | PointerEvent) => {
    const field =
      event.target instanceof Element
        ? event.target.closest("input, textarea, select, [role=combobox]")
        : null;
    if (field && field.getAttribute("name") !== "calc-name") props.store.dismissNameValidation();
  };
  const price = () =>
    preview().canPrice && props.store.context()
      ? costLabel(props.store.cost(), props.preferences.language, props.store.context()!.currency)
      : "—";
  const stockChanged = () => ["MIX_STOCK_CONFLICT", "MIX_STOCK_REQUIRED"].includes(props.store.error() ?? "");
  const columns = createMemo<TableColumn<CalculationRow>[]>(() => [
    {
      id: "type",
      label: props.workflow("ui.table.type"),
      weight: 12,
      width: 76,
      sortable: false,
      value: (row) =>
        props.workflow(row.base || row.ingredientId ? `labels.typeColor.${row.kind}` : "ui.table.ingredient"),
      content: (row) => (
        <span
          class="calculator-ingredient-type"
          data-calculator-line={!row.base ? row.id : undefined}
          style={row.base || row.ingredientId ? typeColorStyle(row.kind) : { color: "var(--muted)" }}
        >
          {props.workflow(
            row.base || row.ingredientId ? `labels.typeColor.${row.kind}` : "ui.table.ingredient"
          )}
        </span>
      )
    },
    {
      id: "ingredient",
      sortable: false,
      label: props.workflow("ui.table.ingredient"),
      weight: 38,
      minWidth: 160,
      value: (row) => {
        const ingredient = row.planned ?? ingredientsById().get(row.ingredientId);
        return ingredient ? ingredientLabel(ingredient) : props.workflow("ui.actions.selectIngredient");
      },
      content: (row) => (
        <div class="calculator-picker-cell">
          <IngredientDropdown
            rows={ownIngredients()}
            target={row}
            catalog={!row.base && !input().isPreMix ? props.store.catalog : undefined}
            highlightOwned={functionColors(props.preferences).shoppingOwnedHighlightEnabled}
            onCatalogSelect={(entry) => props.store.pickCatalog(row, entry)}
            planned={row.planned}
            onAddPlanned={() => void props.store.addPlanned(row.id)}
            addingPlanned={props.store.catalog.blocked()}
            showNicotineStrength
            mode={input()}
            language={props.preferences.language}
            text={props.text}
            workflow={props.workflow}
            mount={props.mount}
            invalid={shortage(row) || invalid(rowTarget(row)) || (!row.base && invalid("recipe-lines"))}
            disabled={disabled() || Boolean(props.pickerDisabled) || props.store.confirmReplace() !== null}
            onSelect={(ingredient) => props.store.pick(row, ingredient)}
          />
        </div>
      )
    },
    {
      id: "percent",
      initialSortDirection: -1,
      label: "%",
      weight: 10,
      width: 92,
      value: (row) => percentage(row.percent, row),
      sortValue: (row) => row.percent,
      summaryContent: (value) => (
        <div class="calculator-percent-control">
          <CalculatorQuantity text={value} />
        </div>
      ),
      content: (row) => (
        <div class="calculator-percent-control">
          <Show
            when={!row.base || row.base === "pg" || row.base === "vg"}
            fallback={<CalculatorQuantity text={percentage(row.percent, row)} />}
          >
            <div class="calculator-percent">
              <DecimalInput
                minimumFractionDigits={2}
                compactIntegers
                emptyAsZero
                validationMessage={props.workflow("invalidFields")}
                min="0"
                max="100"
                step="any"
                wheelStep={0.1}
                aria-label={`${row.name || props.workflow(`labels.typeColor.${row.kind}`)} %`}
                aria-invalid={
                  invalid(rowTarget(row)) ||
                  invalid(`percent:${row.id}`) ||
                  (!row.base && invalid("recipe-lines"))
                }
                value={editablePercent(row)}
                disabled={disabled()}
                onValue={(value) => updatePercent(row, value ?? Number.NaN)}
              />
              <span aria-hidden="true">%</span>
            </div>
          </Show>
          <Show when={!row.base || (row.base === "vpg" && !input().vpgOnlyMode)}>
            <button
              type="button"
              class="calculator-remove"
              title={props.workflow("ui.actions.remove")}
              aria-label={props.workflow("ui.actions.remove")}
              disabled={disabled()}
              onClick={() => {
                if (row.base === "vpg")
                  props.store.update({
                    ...draft(),
                    showVpg: false,
                    input: { ...input(), selectedVpgIngredientId: undefined }
                  });
                else
                  props.store.update({
                    ...draft(),
                    lines: draft().lines.filter((line) => line.id !== row.id)
                  });
              }}
            >
              <Icon name="close" class="button-cross" />
            </button>
          </Show>
        </div>
      )
    },
    {
      id: "aroma",
      sortable: false,
      label: props.workflow("ui.table.aromaShort"),
      weight: 8,
      width: 54,
      value: (row) =>
        row.aroma === 0 && (row.base || row.kind !== "Flavor") ? "-" : percentage(row.aroma, row),
      sortValue: (row) => row.aroma,
      content: (row) => (
        <CalculatorQuantity
          text={row.aroma === 0 && (row.base || row.kind !== "Flavor") ? "-" : percentage(row.aroma, row)}
        />
      ),
      summaryContent: quantitySummary
    },
    {
      id: "nic",
      sortable: false,
      label: "mg/ml",
      weight: 8,
      width: 42,
      value: (row) =>
        row.nicotine === 0 && ["PG", "VG", "Other"].includes(row.kind) ? "-" : format(row.nicotine, row),
      sortValue: (row) => row.nicotine
    },
    {
      id: "pg",
      sortable: false,
      label: "PG %",
      weight: 8,
      width: 54,
      value: (row) => percentage(row.pg, row),
      sortValue: (row) => row.pg,
      content: (row) => <CalculatorQuantity text={percentage(row.pg, row)} />,
      summaryContent: quantitySummary
    },
    {
      id: "vg",
      sortable: false,
      label: "VG %",
      weight: 8,
      width: 54,
      value: (row) => percentage(row.vg, row),
      sortValue: (row) => row.vg,
      content: (row) => <CalculatorQuantity text={percentage(row.vg, row)} />,
      summaryContent: quantitySummary
    },
    {
      id: "ml",
      sortable: false,
      label: "ml",
      weight: 10,
      width: 60,
      value: (row) => volume(row.ml, row),
      sortValue: (row) => row.ml,
      content: (row) => <CalculatorQuantity text={volume(row.ml, row)} />,
      summaryContent: quantitySummary
    },
    {
      id: "grams",
      sortable: false,
      get label() {
        return massUnit();
      },
      weight: 11,
      width: 72,
      value: (row) => weight(row.grams, row),
      sortValue: (row) => row.grams,
      content: (row) => <CalculatorQuantity text={weight(row.grams, row)} />,
      summaryContent: quantitySummary
    }
  ]);
  const summary = () => {
    const totals = preview().result.totals;
    const carrier = actualCarrier(draft(), props.ingredients, preview().result);
    return {
      type: props.workflow("ui.table.total"),
      ingredient: `${props.workflow("calculatorPricePreview")}: ${price()}`,
      percent: percentage(input().totalMl > 0 ? (totals.sumMl / input().totalMl) * 100 : 0),
      aroma: percentage(totals.flavorPct),
      nic: format(totals.nicAchievedMgPerMl),
      pg: percentage(carrier.pg),
      vg: percentage(carrier.vg),
      grams: weight(totals.sumGrams),
      ml: volume(totals.sumMl)
    };
  };
  return (
    <section
      class="calculator-page"
      aria-label={props.text("calculator")}
      inert={props.store.busy()}
      aria-busy={props.store.busy()}
      onFocusIn={dismissNameValidation}
      onPointerDown={dismissNameValidation}
    >
      <div class="calculator-top">
        <div class="calculator-controls">
          <fieldset class="form-frame calculator-target-mix">
            <legend>{props.workflow("ui.recipe.targetMixTitle")}</legend>
            <label>
              {props.workflow("fields.amount")}
              <DecimalInput
                minimumFractionDigits={2}
                compactIntegers
                validationMessage={props.workflow("invalidFields")}
                name="calc-total"
                aria-invalid={invalid("target-volume")}
                min="0.001"
                step="any"
                value={input().totalMl}
                disabled={disabled()}
                onValue={(value) => updateInput({ totalMl: value ?? Number.NaN })}
              />
            </label>
            <label classList={{ "calculator-inactive-field": nicotineTargetInactive() }}>
              {props.workflow("fields.targetNic")}
              <DecimalInput
                minimumFractionDigits={2}
                compactIntegers
                validationMessage={props.workflow("invalidFields")}
                name="calc-nic"
                wheelStep={0.1}
                aria-invalid={invalid("target-nicotine")}
                min="0"
                step="any"
                value={input().targetNicMgPerMl}
                disabled={disabled() || nicotineTargetInactive()}
                onValue={(value) => updateInput({ targetNicMgPerMl: value ?? Number.NaN })}
              />
            </label>
          </fieldset>
          <fieldset class="form-frame">
            <legend>{props.workflow("ui.recipe.premixTitle")}</legend>
            <label class="check-field" title={planHint()}>
              <input
                name="calc-premix"
                type="checkbox"
                role="switch"
                checked={input().isPreMix}
                disabled={disabled() || props.store.planning()}
                onChange={(event) =>
                  props.store.update({
                    ...draft(),
                    startSteeping: false,
                    input: {
                      ...input(),
                      isPreMix: event.currentTarget.checked,
                      vpgOnlyMode: false,
                      nicBaseOnlyMode: false
                    }
                  })
                }
              />
              <span>{props.workflow("fields.preMixShort")}</span>
            </label>
            <label class="check-field">
              <input
                name="calc-allow-nic"
                type="checkbox"
                role="switch"
                checked={input().allowNicInPreMix}
                disabled={disabled() || !input().isPreMix}
                onChange={(event) => updateInput({ allowNicInPreMix: event.currentTarget.checked })}
              />
              <span>{props.workflow("fields.allowNicPreMixShort")}</span>
            </label>
          </fieldset>
          <fieldset class="form-frame">
            <legend>{props.workflow("ui.recipe.stockPanelLabel")}</legend>
            <Show when={!props.store.context()?.inventoryAutomationEnabled}>
              <label class="check-field" title={planHint()}>
                <input
                  name="calc-steeping"
                  type="checkbox"
                  role="switch"
                  checked={draft().startSteeping}
                  disabled={disabled() || input().isPreMix || props.store.planning()}
                  onChange={(event) =>
                    props.store.update({ ...draft(), startSteeping: event.currentTarget.checked })
                  }
                />
                <span>{props.workflow("ui.recipe.mixRecipeLabel")}</span>
              </label>
            </Show>
            <label class="check-field" title={planHint()}>
              <input
                name="calc-stock"
                aria-invalid={invalid("premix-production") || undefined}
                type="checkbox"
                role="switch"
                checked={input().addToPremixStock}
                disabled={disabled() || props.store.planning()}
                onChange={(event) => updateInput({ addToPremixStock: event.currentTarget.checked })}
              />
              <span>
                {props.workflow(
                  input().isPreMix
                    ? "ui.recipe.producePremixLabel"
                    : props.store.context()?.inventoryAutomationEnabled
                      ? "ui.recipe.produceLiquidLabel"
                      : "ui.recipe.fromStockLabel"
                )}
              </span>
            </label>
          </fieldset>
        </div>
        <div class="calculator-metadata">
          <div class="calculator-meta-grid">
            <label class="calculator-rating">
              {props.workflow("ui.recipe.rating")}
              <StarRating
                label={props.workflow("ui.recipe.rating")}
                value={draft().rating}
                disabled={disabled()}
                onChange={(rating) => props.store.update({ ...draft(), rating })}
              />
            </label>
            <div
              class="calculator-name-and-storage"
              classList={{ "with-storage": props.store.context()?.recipePackageManagementEnabled }}
            >
              <label class="calculator-name">
                {props.workflow("ui.recipe.nameLabel")}
                <span class="calculator-field-row">
                  <Icon name="recipeName" class="field-leading-icon" />
                  <span class="calculator-name-controls">
                    <input
                      name="calc-name"
                      aria-invalid={invalid("name")}
                      value={draft().name}
                      disabled={disabled()}
                      placeholder={props.workflow("ui.recipe.namePlaceholder")}
                      onInput={(event) => props.store.update({ ...draft(), name: event.currentTarget.value })}
                    />
                    <Show when={props.onPickRecipe}>
                      <RecipeDropdown
                        rows={props.store.recipes()}
                        loading={props.store.listsLoading()}
                        onOpen={() => void props.store.ensureLists()}
                        selectedId={draft().source?.id}
                        language={props.preferences.language}
                        workflow={props.workflow}
                        mount={props.mount}
                        disabled={
                          Boolean(props.pickerDisabled) || disabled() || props.store.confirmReplace() !== null
                        }
                        onSelect={(id) => props.onPickRecipe?.(id)}
                      />
                    </Show>
                  </span>
                </span>
              </label>
              <Show when={props.store.context()?.recipePackageManagementEnabled}>
                <label class="calculator-output-storage">
                  <span>{props.workflow("ui.storageManager.storage")}</span>
                  <StorageSelect
                    containers={props.storage ?? []}
                    name="calc-output-container"
                    value={props.store.outputLocation().containerId}
                    disabled={disabled()}
                    onChange={(event) =>
                      props.store.updateOutputLocation({
                        containerId: event.currentTarget.value,
                        position: ""
                      })
                    }
                  >
                    <option value="">{props.workflow("ui.storageManager.container")}</option>
                  </StorageSelect>
                </label>
                <label class="calculator-output-position">
                  <span>{props.workflow("ui.storageManager.position")}</span>
                  <input
                    name="calc-output-position"
                    maxLength={6}
                    value={props.store.outputLocation().position}
                    placeholder={STORAGE_POSITION_EXAMPLE}
                    disabled={disabled() || !props.store.outputLocation().containerId}
                    onInput={(event) =>
                      props.store.updateOutputLocation({
                        ...props.store.outputLocation(),
                        position: event.currentTarget.value
                          .toUpperCase()
                          .replace(/[^\p{L}\p{N}-]/gu, "")
                          .slice(0, 6)
                      })
                    }
                  />
                </label>
              </Show>
            </div>
            <label class="calculator-steep">
              {props.workflow("ui.recipe.steepDaysLabel")}
              <span class="calculator-field-row">
                <Icon name="steepDays" class="field-leading-icon" />
                <NumericInput
                  name="calc-steep-days"
                  aria-invalid={invalid("steep-days")}
                  type="number"
                  min="0"
                  max="3650"
                  value={draft().steepDays}
                  disabled={disabled()}
                  onInput={(event) =>
                    props.store.update({ ...draft(), steepDays: event.currentTarget.valueAsNumber })
                  }
                />
              </span>
            </label>
            <label class="calculator-tags">
              {props.workflow("ui.recipe.tagsLabel")}
              <span class="calculator-field-row">
                <Icon name="tags" class="field-leading-icon" />
                <input
                  name="calc-tags"
                  value={draft().tags}
                  placeholder={props.workflow("ui.recipe.tagsPlaceholder")}
                  disabled={disabled()}
                  onInput={(event) => props.store.update({ ...draft(), tags: event.currentTarget.value })}
                />
              </span>
            </label>
            <CategorySelect
              icon="aromaCategory"
              matchWidth
              optionAlignment="left"
              label={props.workflow("ui.recipe.categoryLabel")}
              placeholder={props.workflow("ui.recipe.categoryPlaceholder")}
              searchLabel={props.text("search")}
              emptyLabel={props.text("empty")}
              categories={props.categories}
              selected={draft().categories}
              categoryLabel={(category) => categoryLabel(category, props.preferences.language)}
              disabled={disabled()}
              mount={props.mount}
              onChange={(categories) => props.store.update({ ...draft(), categories })}
            />
          </div>
          <div class="calculator-notes">
            <span>{props.workflow("ui.recipe.notesLabel")}</span>
            <RichNoteEditor
              name="calc-notes"
              label={props.workflow("ui.recipe.notesLabel")}
              text={props.workflow}
              value={draft().notes}
              onHtml={props.onHtmlNotes}
              disabled={disabled()}
              onChange={(notes) => props.store.update({ ...draft(), notes })}
            />
          </div>
        </div>
      </div>
      <div class="calculator-table-area" style={numberWidths()}>
        <header class="list-toolbar">
          <h1>{props.text("ingredients")}</h1>
          <label
            class="check-field"
            title={props.workflow(
              input().vpgOnlyMode
                ? "ui.recipe.nicBaseOnlyModeDisabledByVpgHint"
                : "ui.recipe.nicBaseOnlyModeLabel"
            )}
          >
            <input
              name="calc-nic-only"
              type="checkbox"
              role="switch"
              checked={input().nicBaseOnlyMode}
              disabled={disabled() || input().vpgOnlyMode || input().isPreMix}
              onChange={(event) => updateInput({ nicBaseOnlyMode: event.currentTarget.checked })}
            />
            <span>{props.workflow("ui.recipe.nicBaseOnlyModeLabel")}</span>
          </label>
          <label class="check-field" title={props.workflow("ui.recipe.vpgOnlyModeHint")}>
            <input
              name="calc-vpg-only"
              type="checkbox"
              role="switch"
              checked={input().vpgOnlyMode}
              disabled={disabled() || input().isPreMix || input().nicBaseOnlyMode}
              onChange={(event) => {
                const vpgOnlyMode = event.currentTarget.checked;
                props.store.update({
                  ...draft(),
                  showVpg: vpgOnlyMode ? draft().showVpg : false,
                  input: {
                    ...input(),
                    vpgOnlyMode,
                    selectedVpgIngredientId: vpgOnlyMode ? input().selectedVpgIngredientId : undefined
                  }
                });
              }}
            />
            <span>{props.workflow("ui.recipe.vpgOnlyModeLabel")}</span>
          </label>
          <div class="table-actions">
            <TableLayoutControls
              tableKey="calculator"
              columns={columns()}
              layout={layout()}
              onLayout={updateLayout}
              defaultDensity={props.preferences.density}
              text={props.text}
              mount={props.mount}
            />
            <SaveButton
              type="button"
              class="icon-button"
              title={props.workflow("ui.actions.saveRecipe")}
              aria-label={props.workflow("ui.actions.saveRecipe")}
              disabled={disabled() || !props.store.context()}
              onSave={props.onSave}
            />
            <button
              type="button"
              class="icon-button"
              title={props.workflow("ui.actions.addIngredient")}
              aria-label={props.workflow("ui.actions.addIngredient")}
              disabled={disabled()}
              onClick={() =>
                props.store.update({ ...draft(), lines: [...draft().lines, emptyCalculatorLine()] })
              }
            >
              <Icon name="add" />
            </button>
            <button
              type="button"
              class="icon-button"
              title={props.workflow("ui.actions.resetRows")}
              aria-label={props.workflow("ui.actions.resetRows")}
              disabled={disabled()}
              onClick={() => props.store.reset()}
            >
              <Icon name="reset" />
            </button>
          </div>
        </header>
        <DataTable
          fixedWidths
          fitColumnHeaders
          label={props.text("ingredients")}
          tableKey="calculator"
          rows={displayRows()}
          columns={columns()}
          rowId={(row) => row.id}
          language={props.preferences.language}
          text={props.text}
          layout={{ ...layout(), density: layout().density ?? props.preferences.density }}
          onLayout={updateLayout}
          onSort={sortIngredients}
          summary={summary()}
        />
      </div>
      <Show when={props.store.confirmReplace()}>
        <StatusMessage
          decision
          level="warning"
          source="calculator-replace"
          actions={[
            {
              id: "keep",
              label: props.workflow("ui.setup.cancelAction"),
              run: () => props.store.cancelReplace()
            },
            { id: "discard", label: props.text("discard"), run: () => props.store.replace(), danger: true }
          ]}
        >
          {props.workflow("ui.recipe.replaceCalculatorDraft")}
        </StatusMessage>
      </Show>
      <Show
        when={
          props.store.error() &&
          !(
            props.store.error() === "INVALID_INPUT" &&
            (props.store.issues().length || props.store.shortages().length)
          )
        }
      >
        <StatusMessage
          level={props.store.saved() ? "warning" : "error"}
          source="calculator-operation"
          active={props.store.retryPending()}
          actions={
            props.store.retryPending()
              ? [
                  {
                    id: "retry",
                    label: props.workflow("ui.common.retry"),
                    disabled: props.store.busy(),
                    run: () => props.store.save()
                  }
                ]
              : props.store.saved() ||
                  stockChanged() ||
                  props.store.error() === "OUTPUT_PACKAGE_CHANGED" ||
                  props.store.error() === "RECIPE_SOURCE_CHANGED" ||
                  props.store.error() === "RECIPE_COMPOSITION_CHANGED"
                ? [
                    {
                      id: "refresh",
                      label: props.workflow("refresh"),
                      disabled: props.store.busy(),
                      run: () => props.store.refreshStock()
                    }
                  ]
                : props.store.listsError()
                  ? [
                      {
                        id: "retry",
                        label: props.workflow("ui.common.retry"),
                        disabled: props.store.busy() || props.store.listsLoading(),
                        run: () => props.store.ensureLists()
                      }
                    ]
                  : []
          }
        >
          {props.store.saved()
            ? props.workflow("status.savedRefreshFailed")
            : stockChanged()
              ? props.workflow("calculatorStockChanged")
              : errorText(props.store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <For each={props.store.visibleIssues()}>
        {(issue) => (
          <StatusMessage level="error" source="calculator-validation">
            {props.workflow(issue.key, issue.values)}
          </StatusMessage>
        )}
      </For>
      <For each={props.store.attempted() ? props.store.shortages() : []}>
        {(item) => (
          <StatusMessage level="error" source="calculator-shortage">
            {shortageText(
              item,
              props.store.rows(),
              props.ingredients,
              props.preferences.language,
              props.workflow
            )}
          </StatusMessage>
        )}
      </For>
      <Show
        when={
          !props.store.saved() &&
          preview().canPrice &&
          props.store.cost().overflow &&
          rows.some((row) => row.ingredientId && row.ml > 0)
        }
      >
        <StatusMessage level="warning" source="calculator-price">
          {props.workflow("calculatorPriceUnavailable")}
        </StatusMessage>
      </Show>
      <Show when={props.store.planning() && !props.store.saved() && !props.store.catalog.result()}>
        <StatusMessage level="info" source="calculator-planning">
          {planHint()} {props.workflow("calculatorPlanEstimate")}
        </StatusMessage>
      </Show>
      <CatalogWriteStatus store={props.store.catalog} text={props.workflow} />
      <Show when={props.store.saved() && !props.store.error() && !props.productionOpen}>
        <StatusMessage level="success" source="calculator-save">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
      <Show when={input().isPreMix}>
        <StatusMessage level="info">{props.workflow("ui.warnings.preMixActive")}</StatusMessage>
      </Show>
    </section>
  );
}

function CalculatorQuantity(props: { text: string }) {
  const parts = createMemo(() => {
    const separator = props.text.lastIndexOf(" ");
    return {
      value: separator < 0 ? props.text : props.text.slice(0, separator),
      unit: separator < 0 ? "" : props.text.slice(separator + 1)
    };
  });
  return (
    <Show when={parts().unit} fallback={props.text}>
      <span class="calculator-quantity">
        <span class="calculator-quantity-value">{parts().value}</span>
        <span class="calculator-quantity-unit"> {parts().unit}</span>
      </span>
    </Show>
  );
}
