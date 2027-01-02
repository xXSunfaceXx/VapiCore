import { saveConfirmation } from "../../components/SaveButton";
import { MixFields } from "./MixFields";
import { MissingFlavors } from "./MissingFlavors";
import { MixRequirements } from "./MixRequirements";
import type { Language, LabelKey } from "../../labels";
import type { MassRounding, MassUnit } from "../../../shared/application/workspace-contract";
import { formatDecimal } from "../../format-number";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { createEffect, For, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { errorText, type WorkflowKey, type WorkflowText } from "../text";
import { OutputPackageFields } from "./OutputPackageFields";
import { createProductionStore, type ProductionSource } from "./store";

export function ProductionPanel(props: {
  bridge: ProfileBridge;
  source: ProductionSource;
  text: WorkflowText;
  language: Language;
  labels: (key: LabelKey) => string;
  massUnit?: MassUnit;
  massRounding?: MassRounding;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onDiscardBlocked?: (blocked: boolean) => void;
  onReady: (value: boolean) => void;
  onCommitted: (producedMl: number) => void;
}) {
  const store = createProductionStore(
    untrack(() => props.bridge),
    untrack(() => props.source)
  );
  const submit = async (event: SubmitEvent) => {
    const confirm = saveConfirmation(event);
    const result = await store.submit();
    if (result) {
      confirm?.();
      props.onCommitted(result.producedMl);
    }
  };
  const format = (value: number) => formatDecimal(value, props.language, 6);
  const refreshActions = () =>
    !store.context() || store.needsRefresh() || store.error()
      ? [
          {
            id: "refresh",
            label: props.text("refresh"),
            run: () => void store.refresh(),
            disabled: store.busy() || store.retryPending()
          }
        ]
      : [];
  createEffect(() => props.onDirty(store.dirty()));
  createEffect(() => props.onBusy(store.busy()));
  createEffect(() => props.onDiscardBlocked?.(store.retryPending()));
  createEffect(() => props.onReady(store.canSubmit()));
  onMount(() => void store.refresh());
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onDiscardBlocked?.(false);
    props.onReady(false);
  });
  return (
    <StatusForm
      errorText={props.text("invalidFields")}
      id="recipe-production"
      inert={store.busy()}
      aria-busy={store.busy()}
      class="drawer-form premix-mix-panel"
      onSubmit={submit}
    >
      <Show when={store.draft()}>
        <h3>{store.context()!.name}</h3>
        <MixFields
          prefix="production"
          draft={store.draft()!}
          preview={store.preview()}
          options={store.context()!.options}
          showStock={store.context()!.automation || store.draft()!.fromStock}
          disabled={store.locked()}
          workflow={props.text}
          language={props.language}
          onChange={store.update}
          invalidSource={(kind) => {
            const id = store.draft()![`${kind}Id`];
            return (
              !!id &&
              (!store.context()!.options[kind].some((option) => option.id === id) ||
                Boolean(store.preview()?.shortages.some((shortage) => shortage.ingredientId === id)))
            );
          }}
        />
        <Show when={!store.completed() && store.displayPreview()?.missingFlavors?.length}>
          <MissingFlavors
            rows={store.displayPreview()?.missingFlavors ?? []}
            busy={store.previewing()}
            language={props.language}
            text={props.labels}
            workflow={props.text}
          />
        </Show>
        <MixRequirements
          tableKey="recipe-mix-requirements"
          preview={store.displayPreview()}
          rows={store.displayPreview()?.components ?? []}
          busy={store.previewing()}
          massUnit={props.massUnit}
          massRounding={props.massRounding}
          language={props.language}
          text={props.labels}
          workflow={props.text}
        />
        <Show when={!store.context()!.automation}>
          <fieldset disabled={store.locked()}>
            <legend>{props.text("ui.recipe.stockPanelLabel")}</legend>
            <label class="check-field">
              <input
                type="checkbox"
                name="production-steeping"
                checked={store.draft()!.fromStock || store.draft()!.startSteeping}
                disabled={store.draft()!.fromStock}
                onChange={(event) => store.update({ startSteeping: event.currentTarget.checked })}
              />
              <span>{props.text("ui.recipe.mixRecipeLabel")}</span>
            </label>
            <label class="check-field">
              <input
                type="checkbox"
                name="production-stock"
                checked={store.draft()!.fromStock}
                onChange={(event) => store.update({ fromStock: event.currentTarget.checked })}
              />
              <span>{props.text("ui.recipe.fromStockLabel")}</span>
            </label>
          </fieldset>
        </Show>
        <Show when={store.context()!.output.enabled}>
          <OutputPackageFields
            output={store.draft()!.output}
            context={store.context()!.output}
            valid={Boolean(store.output())}
            prefix="production"
            language={props.language}
            onChange={(output) => store.update({ output })}
            text={props.text}
            disabled={!store.busy() && store.retryPending()}
          />
        </Show>
      </Show>
      <Show
        when={store.draft() && (!store.calculation() || (store.context()?.output.enabled && !store.output()))}
      >
        <StatusMessage level="error">
          {props.text(store.calculation() ? "ui.recipePackages.capacityTooSmall" : "invalidFields")}
        </StatusMessage>
      </Show>
      <Show when={store.preview() && !store.completed()}>
        <For each={store.preview()!.errors}>
          {(key) => (
            <StatusMessage level="error">
              {props.text(
                key === "calculatorPlanOnly" ? "ui.recipeMix.catalogRequired" : (key as WorkflowKey)
              )}
            </StatusMessage>
          )}
        </For>
        <For each={store.preview()!.shortages}>
          {(shortage) => (
            <StatusMessage level="error">
              {props.text(
                shortage.reason === "missing-selection" ? "calculatorMissingBase" : "calculatorStockShortage",
                {
                  name: [shortage.manufacturer, shortage.ingredientName].filter(Boolean).join(" · "),
                  needed: format(shortage.requiredMl),
                  available: format(shortage.availableMl ?? 0),
                  missing: format(shortage.shortfallMl)
                }
              )}
            </StatusMessage>
          )}
        </For>
      </Show>
      <Show when={store.busy() || store.previewing()}>
        <StatusMessage level="info" active>
          {props.text("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.error() && !store.completed()}>
        <StatusMessage
          level="error"
          source="production-error"
          active={store.retryPending()}
          actions={refreshActions()}
        >
          {store.error() === "MIX_STOCK_CONFLICT"
            ? props.text("ui.premixMix.insufficientStock")
            : errorText(store.error()!, props.text)}
        </StatusMessage>
      </Show>
      <Show when={store.retryPending() && !store.busy()}>
        <StatusMessage level="warning" active>
          {props.text("premixRetryPending")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}
