import { NumericInput } from "../../components/NumericInput";
import { Show } from "solid-js";
import type { MetadataContext } from "../../../shared/application/metadata-contract";
import type { Language } from "../../labels";
import type { WorkflowText } from "../text";
import { numericFieldInvalid, stepStockDelta, toMetadataPatch, type MetadataDraft } from "./model";

export function NumericMetadataFields(props: {
  draft: MetadataDraft;
  currency: MetadataContext["currency"];
  language: Language;
  disabled: boolean;
  hideStockHint?: boolean;
  stockInvalid?: boolean;
  stockLabel?: string;
  unitPrice?: number | null;
  text: WorkflowText;
  onChange: (value: MetadataDraft) => void;
}) {
  const symbol = () => ({ EUR: "€", USD: "$", GBP: "£", CHF: "CHF" })[props.currency];
  const unitPrice = () => {
    const value = toMetadataPatch(props.draft, props.currency);
    const price =
      props.unitPrice !== undefined
        ? props.unitPrice
        : value?.action === "price"
          ? value.purchaseCost / value.purchaseVolumeMl
          : null;
    return price === null
      ? "—"
      : new Intl.NumberFormat(props.language, { maximumFractionDigits: 6 }).format(price) +
          " " +
          symbol() +
          "/ml";
  };
  return (
    <>
      <Show when={props.draft.action === "stock" ? props.draft : null}>
        {(draft) => (
          <fieldset class="bulk-numeric-fields" disabled={props.disabled}>
            <label for="bulk-stock-delta">
              {props.stockLabel ?? props.text("ui.bulkEdit.stockDeltaLabel")}
            </label>
            <div class="bulk-stock-control">
              <button
                type="button"
                aria-label={props.text("ui.actions.minus")}
                onClick={() =>
                  props.onChange({ ...draft(), stockDeltaMl: stepStockDelta(draft().stockDeltaMl, -1) })
                }
              >
                −
              </button>
              <NumericInput
                id="bulk-stock-delta"
                name="bulk-stock-delta"
                type="text"
                inputmode="decimal"
                maxlength={32}
                value={draft().stockDeltaMl}
                aria-invalid={
                  props.stockInvalid ||
                  (draft().stockDeltaMl !== "" &&
                    numericFieldInvalid(draft(), props.currency, "stockDeltaMl"))
                }
                onInput={(event) => props.onChange({ ...draft(), stockDeltaMl: event.currentTarget.value })}
              />
              <button
                type="button"
                aria-label={props.text("ui.actions.plus")}
                onClick={() =>
                  props.onChange({ ...draft(), stockDeltaMl: stepStockDelta(draft().stockDeltaMl, 1) })
                }
              >
                +
              </button>
            </div>
            <Show when={!props.hideStockHint}>
              <p class="field-hint">{props.text("ui.bulkEdit.stockDeltaHint")}</p>
            </Show>
          </fieldset>
        )}
      </Show>
      <Show when={props.draft.action === "price" ? props.draft : null}>
        {(draft) => (
          <fieldset class="bulk-numeric-fields" disabled={props.disabled}>
            <div class="bulk-price-fields">
              <label>
                {props.text("ui.ingredient.cost")} ({symbol()})
                <NumericInput
                  name="bulk-purchase-cost"
                  min={0}
                  wheelStep={0.01}
                  type="text"
                  inputmode="decimal"
                  maxlength={32}
                  value={draft().purchaseCost}
                  aria-invalid={
                    draft().purchaseCost !== "" &&
                    numericFieldInvalid(draft(), props.currency, "purchaseCost")
                  }
                  onInput={(event) => props.onChange({ ...draft(), purchaseCost: event.currentTarget.value })}
                />
              </label>
              <label>
                {props.text("ui.ingredient.volumeMl")}
                <NumericInput
                  name="bulk-purchase-volume"
                  min={0}
                  type="text"
                  inputmode="decimal"
                  maxlength={32}
                  value={draft().purchaseVolumeMl}
                  aria-invalid={
                    draft().purchaseVolumeMl !== "" &&
                    numericFieldInvalid(draft(), props.currency, "purchaseVolumeMl")
                  }
                  onInput={(event) =>
                    props.onChange({ ...draft(), purchaseVolumeMl: event.currentTarget.value })
                  }
                />
              </label>
            </div>
            <div class="bulk-price-preview">
              <span>{props.text("ui.ingredient.costPerMl")}</span>
              <strong>{unitPrice()}</strong>
            </div>
          </fieldset>
        )}
      </Show>
    </>
  );
}
