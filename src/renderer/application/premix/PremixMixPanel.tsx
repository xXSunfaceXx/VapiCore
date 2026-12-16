import { MixFields } from "../production/MixFields";
import { MixRequirements } from "../production/MixRequirements";
import { formatCalculation } from "../../format-number";
import type { MassRounding, MassUnit } from "../../../shared/application/workspace-contract";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { createEffect, For, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { PremixMixResult } from "../../../shared/types";
import type { LabelKey, Language } from "../../labels";
import { errorText, type WorkflowKey, type WorkflowText } from "../text";
import { createPremixMixStore } from "./store";
import { OutputPackageFields } from "../production/OutputPackageFields";

export function PremixMixPanel(props: {
  bridge: ProfileBridge;
  recipeId: string;
  language: Language;
  massUnit?: MassUnit;
  massRounding?: MassRounding;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
  onDiscardBlocked?: (blocked: boolean) => void;
  onReady: (ready: boolean) => void;
  onCommitted: (result: PremixMixResult) => void;
}) {
  const store = createPremixMixStore(
    untrack(() => props.bridge),
    untrack(() => props.recipeId)
  );
  const draft = () => store.draft()!;
  const format = (value: number) => formatCalculation(value, props.language);
  const locked = () => !store.busy() && store.retryPending();
  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const result = await store.mix();
    if (result) props.onCommitted(result);
  };
  const refreshActions = () =>
    store.retryPending()
      ? []
      : [
          {
            id: "refresh",
            label: props.workflow("refresh"),
            run: () => void store.refresh(),
            disabled: store.busy()
          }
        ];
  createEffect(() => props.onDirty(store.dirty()));
  createEffect(() => props.onBusy(store.busy()));
  createEffect(() => props.onDiscardBlocked?.(store.retryPending()));
  createEffect(() => props.onReady(store.canMix()));
  onMount(() => void store.refresh());
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onDiscardBlocked?.(false);
    props.onReady(false);
  });
  return (
    <StatusForm
      errorText={props.workflow("invalidFields")}
      id="premix-stock-mix"
      inert={store.busy()}
      aria-busy={store.busy()}
      class="drawer-form premix-mix-panel"
      onSubmit={submit}
    >
      <Show when={store.context() && store.draft()}>
        <h3 class="premix-mix-heading" title={store.context()!.setup.recipeName}>
          {store.context()!.setup.recipeName}
        </h3>
        <div class="premix-mix-stock">
          {props.workflow("labels.recipeColumns.premixStock")}:{" "}
          {format(store.context()!.setup.premixStockMl ?? 0)} ml
        </div>
        <MixFields
          showStock
          prefix="premix"
          draft={draft()}
          preview={store.preview()}
          options={store.context()!.setup.options}
          disabled={locked()}
          onChange={store.update}
          workflow={props.workflow}
          language={props.language}
          invalidSource={(kind) =>
            store.unavailableSources().includes(kind) ||
            Boolean(store.preview()?.shortages.some((entry) => entry.key === kind))
          }
        />
        <MixRequirements
          tableKey="premix-mix-requirements"
          preview={store.displayPreview()}
          busy={store.previewing()}
          massUnit={props.massUnit}
          massRounding={props.massRounding}
          language={props.language}
          text={props.text}
          workflow={props.workflow}
          rows={(store.displayPreview()?.components ?? []).map((row) => ({
            ...row,
            concentrate: row.key === "premix",
            kind: ({ premix: "Flavor", nicotine: "Nicotine", vpg: "Other", pg: "PG", vg: "VG" } as const)[
              row.key
            ]
          }))}
        />
        <Show when={store.context()?.packageManagementEnabled}>
          <OutputPackageFields
            output={store.draft()!.output}
            context={{
              enabled: true,
              inventoryKind: "finished",
              containers: store.context()!.containers
            }}
            valid={Boolean(store.output())}
            prefix="premix"
            onChange={(output) => store.update({ output })}
            text={props.workflow}
            language={props.language}
            disabled={locked()}
          />
        </Show>
      </Show>
      <Show when={store.loading() || store.previewing()}>
        <StatusMessage level="info" active>
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.error()}>
        {(code) => (
          <StatusMessage
            level="error"
            source="premix-error"
            active={store.retryPending()}
            actions={refreshActions()}
          >
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.stockIssue()}>
        {(code) => (
          <StatusMessage level="warning" source="premix-stock" actions={refreshActions()}>
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.retryPending()}>
        <StatusMessage level="warning" active>
          {props.workflow("premixRetryPending")}
        </StatusMessage>
      </Show>
      <Show when={store.context() && !store.context()?.inventoryAutomationEnabled}>
        <StatusMessage level="info">{props.workflow("premixManualStock")}</StatusMessage>
      </Show>
      <Show when={store.draft() && !store.command()}>
        <StatusMessage level="error">{props.workflow("invalidFields")}</StatusMessage>
      </Show>
      <Show when={store.unavailableSources().length > 0}>
        <StatusMessage level="error" source="premix-source" actions={refreshActions()}>
          {props.workflow("premixSourceUnavailable")}
        </StatusMessage>
      </Show>
      <Show when={store.context()?.packageManagementEnabled && store.command() && !store.output()}>
        <StatusMessage level="error">{props.workflow("ui.recipePackages.capacityTooSmall")}</StatusMessage>
      </Show>
      <For
        each={store
          .preview()
          ?.errors.filter(
            (key) => key !== "premixSourceUnavailable" || store.unavailableSources().length === 0
          )}
      >
        {(key) => (
          <StatusMessage
            level="error"
            actions={key === "premixSourceUnavailable" ? refreshActions() : undefined}
          >
            {props.workflow(key as WorkflowKey)}
          </StatusMessage>
        )}
      </For>
      <For each={store.preview()?.shortages}>
        {(entry) => (
          <StatusMessage level="error" source="premix-shortage" actions={refreshActions()}>
            {entry.manufacturer} {entry.name}: {format(entry.availableMl ?? 0)} / {format(entry.requiredMl)}{" "}
            ml
          </StatusMessage>
        )}
      </For>
    </StatusForm>
  );
}
