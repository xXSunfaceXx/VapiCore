import { saveConfirmation } from "../../components/SaveButton";
import { BatchDetails } from "../labels/batches";
import type { LabelEntry } from "../labels/entry";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { OwnerPackageOverview } from "../packages/OwnerPackageOverview";
import { STORAGE_POSITION_EXAMPLE, StorageSelect } from "../storage/StorageOptions";
import { europeanDateLocale } from "../../../shared/language";
import { SearchSelect } from "../../components/SearchSelect";
import { StarRating } from "../../components/StarRating";
import { CategorySelect } from "../../components/CategorySelect";
import { DecimalInput } from "../../components/DecimalInput";
import { formatDecimal } from "../../format-number";
import { calculateIngredientCostPerMl } from "../../../shared/domain/money/ingredient-cost";
import { categoryLabel } from "../categories";
import { messages, type Language } from "../../labels";
import {
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { untrack, For, Show, createEffect, createSignal, onCleanup } from "solid-js";
import type { IngredientRow } from "../../../shared/types";
import type { IngredientContext } from "../../../shared/application/workspace-contract";
import { ingredientDensity } from "../../../shared/domain/mixing/ingredient-density";
import { createOperation, isUncertainErrorCode } from "../operation";
import { errorText, type WorkflowText, type WorkflowKey } from "../text";
import { ingredientEditDraft, newIngredient, prepareIngredient } from "./model";
import { resolveStorageAssignment } from "../../../shared/storage-location";

export function IngredientEditor(props: {
  onLabel?: (entry: LabelEntry) => void;
  row: IngredientRow;
  bridge: Pick<ProfileBridge, "getPackageContext">;
  language: Language;
  mount: () => HTMLElement;
  defaults?: CalculatorDefaults;
  editing: boolean;
  context: IngredientContext;
  text: WorkflowText;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
  onDiscardBlocked?: (blocked: boolean) => void;
  onSave: (row: IngredientRow) => Promise<IngredientRow>;
}) {
  const [draft, setDraft] = createSignal(
    untrack(() => (props.editing ? ingredientEditDraft(props.row) : { ...props.row }))
  );
  const [baseline, setBaseline] = createSignal(untrack(() => JSON.stringify(draft())));
  const [invalid, setInvalid] = createSignal<string[]>([]);
  const [saved, setSaved] = createSignal(false);
  const operation = createOperation();
  const defaults = () => props.defaults ?? defaultCalculatorDefaults();
  createEffect(() => props.onDirty(props.editing && JSON.stringify(draft()) !== baseline()));
  createEffect(() => props.onBusy(operation.busy()));
  createEffect(() => {
    const error = operation.error();
    props.onDiscardBlocked?.(error !== null && isUncertainErrorCode(error));
  });
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onDiscardBlocked?.(false);
  });
  const update = (key: keyof IngredientRow, value: string | number | null) => {
    setDraft((previous) => {
      const next = { ...previous, [key]: value };
      if (key === "storage_container_id" && !value) next.storage_position = null;
      if (
        (key === "pg_pct" || key === "vg_pct") &&
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100
      )
        next[key === "pg_pct" ? "vg_pct" : "pg_pct"] = 100 - value;
      if (key === "purchase_cost" || key === "purchase_volume_ml")
        next.cost_per_ml = calculateIngredientCostPerMl(next.purchase_cost, next.purchase_volume_ml);
      if (key === "pg_pct" || key === "vg_pct" || key === "nic_strength_mg_ml") {
        const density = ingredientDensity(next, defaults());
        if (density !== null) next.density_g_ml = density;
      }
      return next;
    });
    setSaved(false);
  };
  const numberField = (
    field: keyof IngredientRow,
    label: WorkflowKey,
    options: { max?: number; step?: string; disabled?: () => boolean; required?: boolean } = {}
  ) => (
    <label>
      {props.text(label)}
      <DecimalInput
        validationMessage={props.text("invalidFields")}
        placeholder={props.editing ? undefined : ""}
        name={field}
        min="0"
        max={options.max}
        step={options.step ?? "any"}
        wheelStep={
          field === "density_g_ml" || field === "purchase_cost" ? 0.01 : field.endsWith("_pct") ? 0.1 : 1
        }
        required={options.required}
        disabled={!props.editing || options.disabled?.()}
        value={(draft()[field] as number | null) ?? null}
        aria-invalid={invalid().includes(field)}
        onValue={(value) => update(field, value)}
      />
    </label>
  );
  const textField = (
    field: keyof IngredientRow,
    label: WorkflowKey,
    type = "text",
    placeholder?: () => string
  ) => (
    <label>
      {props.text(label)}
      <input
        type={type}
        lang={type === "date" ? europeanDateLocale(props.language) : undefined}
        name={field}
        required={field === "name"}
        placeholder={props.editing ? placeholder?.() : undefined}
        readonly={!props.editing}
        value={String(draft()[field] ?? "")}
        aria-invalid={invalid().includes(field)}
        onInput={(event) => update(field, event.currentTarget.value || null)}
      />
    </label>
  );
  const categoryIds = () => (draft().categories_csv ?? "").split(",").filter(Boolean);
  const stockAlert = () => numberField("low_stock_threshold_ml", "ui.ingredient.alertMl");
  const manualStockFields = () => {
    const storageAssignment = () => resolveStorageAssignment(draft());
    const managedStock = () => props.context.packageManagementEnabled && draft().row_revision !== undefined;
    return (
      <>
        <Show when={managedStock()}>
          <p>{props.text("readOnlyPackages")}</p>
        </Show>
        {numberField("stock_ml", "ui.ingredient.stockMl", {
          get max() {
            return props.context.packageManagementEnabled && draft().row_revision === undefined
              ? 1_000_000
              : undefined;
          },
          disabled: managedStock,
          required: true
        })}
        {stockAlert()}
        <label>
          {props.text("labels.stashColumns.storage")}
          <StorageSelect
            name="storage_container_id"
            containers={props.context.storage}
            disabled={!props.editing || managedStock()}
            value={storageAssignment().storage_container_id ?? ""}
            onChange={(event) => update("storage_container_id", event.currentTarget.value || null)}
          >
            <option value="">—</option>
          </StorageSelect>
        </label>
        <label>
          {props.text("ui.storageManager.position")}
          <input
            name="storage_position"
            maxLength={6}
            disabled={!props.editing || managedStock() || !draft().storage_container_id}
            value={storageAssignment().storage_position ?? ""}
            placeholder={props.editing ? STORAGE_POSITION_EXAMPLE : undefined}
            onInput={(event) => update("storage_position", event.currentTarget.value || null)}
          />
        </label>
      </>
    );
  };
  const unitPrice = () =>
    calculateIngredientCostPerMl(draft().purchase_cost, draft().purchase_volume_ml) ?? draft().cost_per_ml;
  return (
    <StatusForm
      errorText={props.text("invalidFields")}
      id="real-ingredient-editor"
      class="drawer-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!props.editing) return;
        const parsed = prepareIngredient(draft());
        if (!parsed.success) {
          setInvalid(parsed.error.issues.flatMap((issue) => issue.path.map(String)));
          return;
        }
        setInvalid([]);
        const confirm = saveConfirmation(event);
        void operation.runAction(async () => {
          const updated = await props.onSave(parsed.data);
          const next = props.row.row_revision === undefined ? newIngredient(defaults()) : updated;
          setDraft(next);
          setBaseline(JSON.stringify(next));
          setSaved(true);
          confirm?.();
        });
      }}
    >
      <fieldset disabled={operation.busy()}>
        <legend>{props.text("fields")}</legend>
        {textField("name", "labels.stashColumns.name", "text", () =>
          props.text(draft().kind === "Flavor" ? "flavorNameExample" : "ui.recipe.namePlaceholder")
        )}
        <Show when={!props.editing}>
          <BatchDetails
            owner={{ kind: "ingredient", id: props.row.id }}
            batches={props.row.production_batches}
            language={props.language}
            onLabel={props.onLabel}
          />
        </Show>
        <div class="paired-fields ingredient-identity-fields">
          <label>
            {props.text("labels.stashColumns.kind")}
            <select
              name="kind"
              disabled={!props.editing}
              value={draft().kind}
              onChange={(event) => {
                const kind = event.currentTarget.value as IngredientRow["kind"];
                setDraft((previous) => {
                  const next = {
                    ...previous,
                    kind,
                    ...(kind === "PG"
                      ? { pg_pct: 100, vg_pct: 0, density_g_ml: defaults().densityPg }
                      : kind === "VG"
                        ? { pg_pct: 0, vg_pct: 100, density_g_ml: defaults().densityVg }
                        : kind === "Nicotine"
                          ? {
                              pg_pct: defaults().defaultNicPg,
                              vg_pct: defaults().defaultNicVg,
                              nic_strength_mg_ml: defaults().defaultNicBaseStrength
                            }
                          : kind === "Flavor"
                            ? { pg_pct: 100, vg_pct: 0, density_g_ml: defaults().densityFlavor }
                            : {})
                  };
                  return { ...next, density_g_ml: ingredientDensity(next, defaults()) ?? next.density_g_ml };
                });
                setSaved(false);
              }}
            >
              <For each={["Flavor", "Nicotine", "Other", "PG", "VG"] as const}>
                {(kind) => <option value={kind}>{props.text(`labels.typeColor.${kind}`)}</option>}
              </For>
            </select>
          </label>
          <SearchSelect
            name="manufacturer"
            label={props.text("labels.stashColumns.manufacturer")}
            value={draft().manufacturer}
            options={(props.context.manufacturers ?? []).map((code) => ({ value: code, label: code }))}
            placeholder={props.editing ? "FA" : "—"}
            searchLabel={messages[props.language].search}
            emptyLabel={messages[props.language].empty}
            allowCustom
            required
            disabled={!props.editing || operation.busy()}
            mount={props.mount}
            onChange={(value) => update("manufacturer", value)}
          />
        </div>
        <div class="ingredient-rating field-summary">
          <span>{props.text("labels.stashColumns.rating")}</span>
          <StarRating
            label={props.text("labels.stashColumns.rating")}
            tone="ingredient"
            value={draft().rating}
            disabled={!props.editing || operation.busy()}
            onChange={(value) => update("rating", value)}
          />
        </div>
        <CategorySelect
          optionAlignment="left"
          label={props.text("ui.ingredient.category")}
          placeholder={props.text("ui.recipe.categoryPlaceholder")}
          searchLabel={messages[props.language].search}
          emptyLabel={messages[props.language].empty}
          categories={props.context.categories.entries}
          selected={categoryIds()}
          categoryLabel={(category) => categoryLabel(category, props.language)}
          disabled={!props.editing || operation.busy()}
          mount={props.mount}
          onChange={(selected) => update("categories_csv", selected.join(",") || null)}
        />
        <label>
          {props.text("ui.recipe.tagsLabel")}
          <input
            name="ingredient-tags"
            placeholder={props.editing ? props.text("ui.recipe.tagsPlaceholder") : undefined}
            maxlength={4000}
            value={draft().tags_csv ?? ""}
            disabled={!props.editing || operation.busy()}
            onInput={(event) => update("tags_csv", event.currentTarget.value || null)}
          />
        </label>
      </fieldset>
      <fieldset disabled={operation.busy()}>
        <legend>{props.text("carrier")}</legend>
        <div class="paired-fields">
          {numberField("pg_pct", "ui.ingredient.pgPct", {
            max: 100,
            required: true,
            disabled: () => draft().kind === "PG" || draft().kind === "VG"
          })}
          {numberField("vg_pct", "ui.ingredient.vgPct", {
            max: 100,
            required: true,
            disabled: () => draft().kind === "PG" || draft().kind === "VG"
          })}
        </div>
        <div class="ingredient-single-field">
          {numberField("density_g_ml", "ui.ingredient.densityShort", { required: true })}
        </div>
        <Show when={draft().kind === "Nicotine"}>
          {numberField("nic_strength_mg_ml", "ui.ingredient.nicotineMgMl", { required: true })}
        </Show>
      </fieldset>
      <Show when={draft().kind === "Flavor"}>
        <fieldset disabled={operation.busy()}>
          <legend>{props.text("dosage")}</legend>
          <div class="paired-fields">
            {numberField("user_single_pct", "ui.ingredient.customSinglePct", { max: 100 })}
            {numberField("user_recommended_pct", "ui.ingredient.customRecommendedPct", { max: 100 })}
          </div>
          <div class="ingredient-single-field">
            {numberField("user_max_pct", "ui.ingredient.customMaxPct", { max: 100 })}
          </div>
          <div class="paired-fields ingredient-steeping-fields">
            {numberField("steep_days", "ui.ingredient.steepDaysFrom", { step: "1" })}
            {numberField("steep_days_max", "ui.ingredient.steepDaysTo", { step: "1" })}
          </div>
        </fieldset>
      </Show>
      <fieldset disabled={operation.busy()}>
        <legend>{props.text("stock")}</legend>
        <Show when={props.context.packageManagementEnabled && !props.editing} fallback={manualStockFields()}>
          <OwnerPackageOverview
            owner={{ group: "ingredients", id: props.row.id }}
            bridge={props.bridge}
            language={props.language}
            text={(key) => messages[props.language][key]}
            workflow={props.text}
          />
          <div class="ingredient-detail-stock-alert">{stockAlert()}</div>
        </Show>
      </fieldset>
      <fieldset disabled={operation.busy()}>
        <legend>{props.text("costs")}</legend>
        <div class="paired-fields">
          {numberField("purchase_cost", "ui.ingredient.cost")}
          {numberField("purchase_volume_ml", "ui.ingredient.volumeMl")}
        </div>
        <label>
          {props.text("ui.ingredient.costPerMl")}
          <output name="cost_per_ml">
            {unitPrice() !== null && Number.isFinite(unitPrice())
              ? formatDecimal(unitPrice()!, props.language, 6)
              : "—"}
          </output>
        </label>
        {textField("purchase_date", "ui.ingredient.purchaseDate", "date")}
        {textField("vendor", "ui.ingredient.vendor", "text", () => props.text("vendorNameExample"))}
      </fieldset>
      <fieldset disabled={operation.busy()}>
        <legend>{props.text("links")}</legend>
        {textField("url", "labels.stashColumns.url", "url", () => "https://alltheflavors.com/flavor/…")}
        {textField("shop_url", "ui.shopping.shopUrl", "url", () => "https://shop.example/…")}
        <label>
          {props.text("ui.ingredient.notes")}
          <textarea
            name="notes"
            placeholder={props.editing ? props.text("notePlaceholder") : undefined}
            readonly={!props.editing}
            rows={5}
            value={draft().notes ?? ""}
            onInput={(event) => update("notes", event.currentTarget.value || null)}
          />
        </label>
      </fieldset>
      <Show when={invalid().length}>
        <StatusMessage level="error">{props.text("invalidFields")}</StatusMessage>
      </Show>
      <Show when={operation.error()}>
        {(code) => <StatusMessage level="error">{errorText(code(), props.text)}</StatusMessage>}
      </Show>
      <Show when={saved()}>
        <StatusMessage level="success" source="ingredient-save">
          {props.text("saved")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}
