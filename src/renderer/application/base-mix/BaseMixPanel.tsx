import { SaveButton, saveConfirmation } from "../../components/SaveButton";
import { createStore, reconcile } from "solid-js/store";
import { createEffect, createMemo, createSignal, For, onMount, Show, untrack } from "solid-js";
import { NumericInput } from "../../components/NumericInput";
import { createSelectBinding } from "../../components/createSelectBinding";
import { formatCalculation, formatMass, formatVolume } from "../../format-number";
import { SearchSelect } from "../../components/SearchSelect";
import { CategorySelect } from "../../components/CategorySelect";
import { categoryLabel } from "../categories";
import { BASE_MIX_TYPES, MAX_BASE_MIX_ROWS } from "../../../shared/application/base-mix-contract";
import { baseSourceKind } from "../../../shared/application/base-mix-calculation";
import type { IngredientRow } from "../../../shared/types";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import { DEFAULT_MASS_UNIT } from "../../../shared/constants";
import type { LabelKey, Language } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import { emptyTableLayout, type TableLayout } from "../../table-layout";
import { IngredientDropdown } from "../calculator/IngredientDropdown";
import { ingredientLabel } from "../calculator/manufacturer";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { StatusForm } from "../../status/StatusForm";
import type { WorkflowText } from "../text";
import { typeColorStyle } from "../colors/presentation";
import { inputNumber } from "../production/output-model";
import type { BaseRowDraft } from "./model";
import type { BaseMixStore } from "./store";
import { baseMixText, baseFailureText, baseErrorText } from "./text";
import "./base-mix.css";

const sourceKinds: readonly IngredientRow["kind"][] = ["Nicotine", "Other", "PG", "VG"];
type RowNumber = "nicotine" | "pg" | "vg" | "amountMl";

export function BaseMixPanel(props: {
  store: BaseMixStore;
  preferences: WorkspacePreferences;
  manufacturers: readonly string[];
  onPreferences: (value: WorkspacePreferences) => void;
  mount: () => HTMLElement;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  blocked?: boolean;
}) {
  const store = untrack(() => props.store);
  const copy = (
    key: Parameters<ReturnType<typeof baseMixText>>[0],
    values: Record<string, string | number> = {}
  ) => baseMixText(props.language)(key, values);
  const targetCaption = (
    key: "ui.settings.nicBaseCalcTargetVolume" | "ui.settings.nicBaseCalcTargetStrength",
    unit: "ml" | "mg/ml"
  ) => {
    const language = props.language;
    return language === "fr" || language === "es" || (language === "en" && unit === "mg/ml")
      ? unit
      : copy(key);
  };
  const [tableRows, setTableRows] = createStore<BaseRowDraft[]>([]);
  createEffect(() =>
    setTableRows(
      reconcile(
        store.draft().rows.map((row) => ({ ...row })),
        { key: "id" }
      )
    )
  );
  const [resetting, setResetting] = createSignal(false);
  const fromStock = createMemo(() => store.draft().fromStock);
  const targetEnabled = createMemo(() => store.draft().targetEnabled);
  const locked = () =>
    Boolean(props.blocked) || !store.context() || (!store.busy() && store.locked()) || resetting();
  const format = (value: number) => formatCalculation(value, props.language);
  const volume = (value: number) => formatVolume(value, props.language, props.preferences.massRounding);
  const massUnit = () => props.preferences.massUnit ?? DEFAULT_MASS_UNIT;
  const weight = (grams: number) =>
    formatMass(grams, props.language, massUnit(), props.preferences.massRounding);
  const ingredients = createMemo(
    () => new Map((store.context()?.ingredients ?? []).map((row) => [row.id, row]))
  );
  const source = (row: BaseRowDraft) => (fromStock() ? ingredients().get(row.ingredientId) : undefined);
  const type = (row: BaseRowDraft) => (fromStock() && !row.ingredientId ? "" : row.type);
  const typeName = (value: BaseRowDraft["type"]) =>
    value
      ? props.workflow(`labels.typeColor.${baseSourceKind(value) as "Nicotine" | "Other" | "PG" | "VG"}`)
      : props.workflow("ui.table.ingredient");
  const result = () => {
    const value = store.preview();
    return value?.ok ? value : null;
  };
  const previewRow = (row: BaseRowDraft) => result()?.rows.find((entry) => entry.id === row.id);
  const nicotineTargetMissing = () => {
    const preview = store.preview();
    return preview?.ok === false && preview.code === "nicotine-target-required";
  };
  const invalid = (row: BaseRowDraft) => {
    const value = store.preview();
    return value?.ok === false && value.invalidRows.includes(row.id);
  };
  const numberValue = (row: BaseRowDraft, field: RowNumber) => {
    if (field === "amountMl") return row.amountMl;
    const ingredient = source(row);
    if (fromStock())
      return ingredient
        ? String(
            field === "nicotine"
              ? (ingredient.nic_strength_mg_ml ?? 0)
              : field === "pg"
                ? ingredient.pg_pct
                : ingredient.vg_pct
          )
        : "";
    return row[field];
  };
  const numericCell = (row: BaseRowDraft, field: RowNumber) => {
    const readonly = () =>
      field === "amountMl"
        ? targetEnabled()
        : fromStock() || row.type === "PG" || row.type === "VG" || !row.type;
    const display = () => {
      if (field === "amountMl") return previewRow(row) ? volume(previewRow(row)!.ml) : "–";
      if (!type(row) || (field === "nicotine" && (row.type === "PG" || row.type === "VG"))) return "–";
      const value = inputNumber(numberValue(row, field));
      return numberValue(row, field) && Number.isFinite(value) ? format(value) : "–";
    };
    return (
      <Show when={!readonly()} fallback={<span class="base-result-number">{display()}</span>}>
        <div class="base-number-field" classList={{ "with-unit": field === "pg" || field === "vg" }}>
          <NumericInput
            name={`base-source-${field}-${row.id}`}
            aria-label={`${typeName(type(row))} ${field === "amountMl" ? "ml" : field === "nicotine" ? "mg/ml" : field.toUpperCase() + " %"}`}
            min={0}
            max={field === "pg" || field === "vg" ? 100 : field === "nicotine" ? 1000 : 1_000_000}
            wheelStep={field === "amountMl" ? 1 : 0.1}
            type="text"
            inputmode="decimal"
            maxlength={20}
            value={numberValue(row, field)}
            aria-invalid={invalid(row) || !Number.isFinite(inputNumber(numberValue(row, field))) || undefined}
            disabled={locked()}
            onInput={(event) => store.updateRow(row.id, { [field]: event.currentTarget.value })}
          />
          <Show when={field === "pg" || field === "vg"}>
            <span aria-hidden="true">%</span>
          </Show>
        </div>
      </Show>
    );
  };
  const sourceName = (row: BaseRowDraft) => {
    const ingredient = source(row);
    return ingredient ? ingredientLabel(ingredient) : row.ingredientId || copy("chooseSource");
  };
  function ManualTypeSelect(cell: { row: BaseRowDraft }) {
    const binding = createSelectBinding(
      () => cell.row.type,
      () => BASE_MIX_TYPES
    );
    return (
      <select
        ref={binding}
        name={`base-source-type-${cell.row.id}`}
        aria-label={props.workflow("ui.table.type")}
        value={cell.row.type}
        disabled={locked()}
        class="base-source-type"
        style={
          cell.row.type ? typeColorStyle(baseSourceKind(cell.row.type) as IngredientRow["kind"]) : undefined
        }
        onChange={(event) =>
          store.updateRow(cell.row.id, { type: event.currentTarget.value as BaseRowDraft["type"] })
        }
      >
        <option value="">{copy("chooseType")}</option>
        <For each={BASE_MIX_TYPES}>{(value) => <option value={value}>{typeName(value)}</option>}</For>
      </select>
    );
  }
  const columns = createMemo<TableColumn<BaseRowDraft>[]>(() => [
    {
      id: "type",
      label: props.workflow("ui.table.type"),
      weight: 20,
      minWidth: 110,
      width: fromStock() ? 110 : undefined,
      value: (row) => typeName(type(row)),
      content: (row) => (
        <Show
          when={!fromStock()}
          fallback={
            <span
              class="base-source-type"
              style={
                type(row) ? typeColorStyle(baseSourceKind(row.type) as IngredientRow["kind"]) : undefined
              }
            >
              {typeName(type(row))}
            </span>
          }
        >
          <ManualTypeSelect row={row} />
        </Show>
      )
    },
    ...(fromStock()
      ? [
          {
            id: "source",
            label: props.workflow("ui.table.ingredient"),
            weight: 40,
            minWidth: 180,
            value: (row: BaseRowDraft) => sourceName(row),
            content: (row: BaseRowDraft) => (
              <div class="calculator-picker-cell">
                <IngredientDropdown
                  rows={store.context()?.ingredients ?? []}
                  target={{
                    id: row.id,
                    kind: (baseSourceKind(row.type) as IngredientRow["kind"]) || "Other",
                    ingredientId: row.ingredientId,
                    name: row.ingredientId ? sourceName(row) : ""
                  }}
                  allowedKinds={sourceKinds}
                  language={props.language}
                  text={props.text}
                  workflow={props.workflow}
                  mount={props.mount}
                  disabled={locked()}
                  invalid={invalid(row)}
                  onSelect={(ingredient) => store.selectSource(row.id, ingredient)}
                />
              </div>
            )
          }
        ]
      : []),
    ...(
      [
        ["nicotine", "mg/ml"],
        ["pg", "PG %"],
        ["vg", "VG %"],
        ["ml", "ml"],
        ["grams", "g"]
      ] as const
    ).map(
      ([id, label]): TableColumn<BaseRowDraft> => ({
        id,
        get label() {
          return id === "grams" ? massUnit() : label;
        },
        weight: 12,
        width: id === "ml" ? 110 : 90,
        value: (row) => {
          const value = previewRow(row);
          const raw =
            id === "ml"
              ? !targetEnabled()
                ? inputNumber(row.amountMl)
                : value?.ml
              : id === "grams"
                ? value?.grams
                : inputNumber(numberValue(row, id));
          return raw !== undefined && Number.isFinite(raw)
            ? id === "grams"
              ? weight(raw)
              : id === "ml" && targetEnabled()
                ? volume(raw)
                : format(raw)
            : "–";
        },
        sortValue: (row) =>
          id === "ml"
            ? !targetEnabled()
              ? inputNumber(row.amountMl)
              : (previewRow(row)?.ml ?? -1)
            : id === "grams"
              ? (previewRow(row)?.grams ?? -1)
              : inputNumber(numberValue(row, id)),
        content: (row) =>
          id === "grams" ? (
            <span class="base-result-number">{previewRow(row) ? weight(previewRow(row)!.grams) : "–"}</span>
          ) : (
            numericCell(row, id === "ml" ? "amountMl" : id)
          )
      })
    ),
    {
      id: "remove",
      label: "",
      compactWidth: 30,
      width: 30,
      weight: 1,
      sortable: false,
      value: () => "",
      content: (row) => (
        <button
          type="button"
          class="calculator-remove"
          aria-label={props.workflow("ui.actions.delete")}
          disabled={locked() || store.draft().rows.length === 1}
          onClick={() => store.remove(row.id)}
        >
          <Icon name="close" class="button-cross" />
        </button>
      )
    }
  ]);
  const layout = () => props.preferences.baseMixLayout ?? emptyTableLayout();
  const updateLayout = (value: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      baseMixLayout: { ...value, order: [...value.order], hidden: [...value.hidden] }
    });
  onMount(() => void store.load());
  return (
    <StatusForm
      id="base-mix-editor"
      class="base-mix-page"
      aria-busy={store.busy()}
      inert={store.busy() || props.blocked}
      errorText={props.workflow("invalidFields")}
      onSubmit={(event) => {
        event.preventDefault();
        if (!props.blocked && !resetting()) void store.save(saveConfirmation(event));
      }}
    >
      <div class="base-mix-top">
        <fieldset class="form-frame base-mix-target" disabled={!targetEnabled() || locked()}>
          <legend>{props.workflow("ui.recipe.targetMixTitle")}</legend>
          <div class="base-mix-fields">
            <For
              each={
                [
                  ["targetMl", "ui.settings.nicBaseCalcTargetVolume", "ml"],
                  ["nicotine", "ui.settings.nicBaseCalcTargetStrength", "mg/ml"],
                  ["pg", "PG %", null],
                  ["vg", "VG %", null]
                ] as const
              }
            >
              {([field, key, unit]) => (
                <label title={unit ? copy(key) : undefined}>
                  {unit ? targetCaption(key, unit) : key}
                  <NumericInput
                    name={`base-target-${field}`}
                    aria-label={unit ? copy(key) : undefined}
                    min={0}
                    max={field === "pg" || field === "vg" ? 100 : field === "nicotine" ? 1000 : 1_000_000}
                    wheelStep={field === "targetMl" ? 1 : 0.1}
                    type="text"
                    inputmode="decimal"
                    maxlength={20}
                    value={store.draft()[field]}
                    aria-invalid={
                      (field === "nicotine" && nicotineTargetMissing()) ||
                      (!Number.isFinite(inputNumber(store.draft()[field])) &&
                        (field !== "nicotine" || !!store.draft().nicotine.trim())) ||
                      undefined
                    }
                    onInput={(event) => store.update({ [field]: event.currentTarget.value })}
                  />
                </label>
              )}
            </For>
          </div>
        </fieldset>
        <div class="base-mix-output">
          <div class="base-mix-identity">
            <label>
              {copy("ui.settings.nicBaseCalcName")}
              <input
                name="base-output-name"
                maxlength={250}
                required
                value={store.draft().name}
                placeholder={copy("ui.settings.nicBaseCalcName")}
                disabled={locked()}
                onInput={(event) => store.update({ name: event.currentTarget.value })}
              />
            </label>
            <SearchSelect
              name="base-output-manufacturer"
              label={copy("ui.settings.nicBaseCalcManufacturer")}
              value={store.draft().manufacturer}
              options={props.manufacturers.map((code) => ({ value: code, label: code }))}
              placeholder={copy("ui.settings.nicBaseCalcManufacturer")}
              searchLabel={props.text("search")}
              emptyLabel={props.text("empty")}
              allowCustom
              required
              disabled={locked()}
              mount={props.mount}
              onChange={(manufacturer) => store.update({ manufacturer })}
            />
          </div>
          <div class="base-mix-metadata">
            <CategorySelect
              optionAlignment="left"
              matchWidth
              label={props.workflow("ui.ingredient.category")}
              placeholder={props.workflow("ui.recipe.categoryPlaceholder")}
              searchLabel={props.text("search")}
              emptyLabel={props.text("empty")}
              categories={store.context()?.categories.entries ?? []}
              selected={store.outputCategories()}
              categoryLabel={(category) => categoryLabel(category, props.language)}
              disabled={locked()}
              mount={props.mount}
              onChange={(categories) =>
                store.update({
                  categories: categories.filter((id) =>
                    store.context()?.categories.entries.some((entry) => entry.id === id)
                  )
                })
              }
            />
            <label>
              {props.workflow("ui.recipe.tagsLabel")}
              <input
                name="base-output-tags"
                maxlength={4000}
                value={store.outputTags()}
                placeholder={props.workflow("ui.recipe.tagsPlaceholder")}
                disabled={locked()}
                onInput={(event) => store.update({ tags: event.currentTarget.value })}
              />
            </label>
          </div>
          <dl class="base-mix-result">
            <div>
              <dt
                title={copy("ui.settings.nicBaseCalcTargetVolume")}
                aria-label={copy("ui.settings.nicBaseCalcTargetVolume")}
              >
                {targetCaption("ui.settings.nicBaseCalcTargetVolume", "ml")}
              </dt>
              <dd>{result() ? volume(result()!.totalMl) + " ml" : "–"}</dd>
            </div>
            <div>
              <dt
                title={copy("ui.settings.nicBaseCalcTargetStrength")}
                aria-label={copy("ui.settings.nicBaseCalcTargetStrength")}
              >
                {targetCaption("ui.settings.nicBaseCalcTargetStrength", "mg/ml")}
              </dt>
              <dd>{result() ? format(result()!.nicotine) + " mg/ml" : "–"}</dd>
            </div>
            <div>
              <dt>PG / VG</dt>
              <dd>{result() ? `${format(result()!.pg)} / ${format(result()!.vg)} %` : "–"}</dd>
            </div>
          </dl>
        </div>
      </div>
      <div class="base-mix-toolbar">
        <label class="check-field">
          <input
            name="base-from-stock"
            type="checkbox"
            role="switch"
            checked={fromStock()}
            disabled={locked()}
            onChange={(event) => store.update({ fromStock: event.currentTarget.checked })}
          />
          {copy("ui.settings.nicBaseCalcModeStock")}
        </label>
        <label class="check-field">
          <input
            name="base-free-input"
            type="checkbox"
            role="switch"
            checked={!targetEnabled()}
            disabled={locked()}
            onChange={(event) => store.update({ targetEnabled: !event.currentTarget.checked })}
          />
          {copy("ui.settings.nicBaseCalcTargetToggle")}
        </label>
        <div class="table-actions">
          <TableLayoutControls
            tableKey="base-mix"
            columns={columns()}
            layout={layout()}
            onLayout={updateLayout}
            defaultDensity={props.preferences.density}
            text={props.text}
            mount={props.mount}
          />
          <SaveButton
            type="submit"
            class="icon-button"
            data-base-save
            disabled={props.blocked || !store.canSave() || resetting()}
            title={copy("ui.settings.nicBaseCalcSaveAsIngredient")}
            aria-label={copy("ui.settings.nicBaseCalcSaveAsIngredient")}
          />
          <button
            type="button"
            class="icon-button"
            data-base-add
            disabled={locked() || store.draft().rows.length >= MAX_BASE_MIX_ROWS}
            aria-label={copy("ui.settings.nicBaseCalcAddSource")}
            title={copy("ui.settings.nicBaseCalcAddSource")}
            onClick={() => store.add()}
          >
            <Icon name="add" />
          </button>
          <button
            type="button"
            class="icon-button"
            data-base-reset
            disabled={locked()}
            aria-label={props.workflow("ui.actions.resetRows")}
            title={props.workflow("ui.actions.resetRows")}
            onClick={() => setResetting(true)}
          >
            <Icon name="reset" />
          </button>
        </div>
      </div>
      <DataTable
        tableKey="base-mix"
        label={copy("ui.settings.nicBaseCalcSources")}
        rows={tableRows}
        columns={columns()}
        rowId={(row) => row.id}
        text={props.text}
        language={props.language}
        fixedWidths
        fitColumnHeaders
        layout={{ ...layout(), density: layout().density ?? props.preferences.density }}
        onLayout={updateLayout}
        summary={
          result()
            ? {
                type: copy("ui.settings.nicBaseCalcSourcesTotal"),
                nicotine: format(result()!.nicotine),
                pg: format(result()!.pg),
                vg: format(result()!.vg),
                ml: volume(result()!.totalMl),
                grams: weight(result()!.totalGrams)
              }
            : undefined
        }
      />
      <Show when={store.busy()}>
        <StatusMessage level="info" active>
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.dirty() && !store.completed() && !store.error() && !store.busy() && !result()}>
        <StatusMessage level="warning">
          {baseFailureText(
            store.preview()?.ok === false
              ? (store.preview() as { code: Parameters<typeof baseFailureText>[0] }).code
              : "invalid-input",
            props.language,
            typeName(store.draft().rows.find((row) => invalid(row))?.type ?? "")
          )}
        </StatusMessage>
      </Show>
      <Show when={store.error()}>
        {(code) => (
          <StatusMessage
            source="base-mix-error"
            active={Boolean(store.pending())}
            level="error"
            actions={
              !store.pending()
                ? [{ id: "reload", label: props.workflow("refresh"), run: () => void store.refresh() }]
                : undefined
            }
          >
            {baseErrorText(code(), props.language, props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.completed()}>
        {(value) => (
          <StatusMessage source="base-mix-saved" level="success">
            {copy("saved", { amount: format(value().addedMl) })}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.completed() && store.needsRefresh()}>
        <StatusMessage
          level="warning"
          actions={[{ id: "reload", label: props.workflow("refresh"), run: () => void store.refresh() }]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={store.pending()}>
        <StatusMessage level="warning" active>
          {props.workflow("metadataPending")}
        </StatusMessage>
      </Show>
      <Show when={resetting()}>
        <StatusMessage
          level="warning"
          decision
          actions={[
            {
              id: "base-reset",
              label: props.workflow("ui.actions.resetRows"),
              run: () => {
                store.reset();
                setResetting(false);
              }
            },
            {
              id: "base-reset-cancel",
              label: props.workflow("ui.actions.cancel"),
              run: () => setResetting(false)
            }
          ]}
        >
          {copy("resetConfirm")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}
