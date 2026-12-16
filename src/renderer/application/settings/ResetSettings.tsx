import { For, Show } from "solid-js";
import { resetActions, resetLabelKeys } from "../../../shared/application/settings-contract";
import { SettingsLayout } from "../../components/SettingsPage";
import { SettingsExplanation } from "../../components/SettingsExplanation";
import { StatusMessage } from "../../status/Status";
import type { WorkflowText } from "../text";
import type { ResetStore } from "./reset-store";
import type { SettingsText } from "./text";
import "./settings.css";

export function ResetSettings(props: { store: ResetStore; text: SettingsText }) {
  return (
    <SettingsLayout title={props.text("resetTitle")}>
      <div class="maintenance-settings" data-flow="data-reset">
        <p class="field-hint">{props.text("resetHint")}</p>
        <div class="reset-selection">
          <label class="reset-option">
            <input
              type="checkbox"
              role="switch"
              data-reset-all
              checked={props.store.allSelected()}
              disabled={props.store.active() || props.store.blocked()}
              onChange={(event) => props.store.selectAll(event.currentTarget.checked)}
            />
            <span>{props.text("resetAll")}</span>
          </label>
          <For each={resetActions}>
            {(action) => (
              <label class="reset-option">
                <input
                  type="checkbox"
                  role="switch"
                  data-reset-action={action}
                  checked={props.store.selected().includes(action)}
                  disabled={props.store.active() || props.store.blocked()}
                  onChange={(event) => props.store.select(action, event.currentTarget.checked)}
                />
                <span>{props.text(resetLabelKeys[action])}</span>
              </label>
            )}
          </For>
        </div>
        <div class="button-row">
          <button
            type="button"
            class="danger"
            data-reset-submit
            disabled={props.store.active() || props.store.blocked() || !props.store.selected().length}
            onClick={() => void props.store.begin()}
          >
            {props.text("resetSelected")}
          </button>
        </div>
        <SettingsExplanation title={props.text("explanation")}>
          <p class="field-hint">{props.text("resetWarningDetail")}</p>
          <p class="field-hint">{props.text("ingredientImpact")}</p>
          <p class="field-hint">{props.text("pricesImpact")}</p>
          <p class="field-hint">{props.text("ratingsImpact")}</p>
          <p class="field-hint">{props.text("statisticsImpact")}</p>
        </SettingsExplanation>
      </div>
    </SettingsLayout>
  );
}
export function ResetStatus(props: { store: ResetStore; text: SettingsText; workflow: WorkflowText }) {
  const failure = () =>
    props.store.refreshFailed()
      ? "refreshFailed"
      : props.store.pending()
        ? "resetPending"
        : props.store.error() === "RESET_CHANGED"
          ? "resetChanged"
          : props.store.error() === "RESET_EXPIRED"
            ? "resetExpired"
            : "resetFailed";
  return (
    <>
      <Show when={!props.store.pending() && props.store.preview()}>
        {(preview) => (
          <StatusMessage
            source="reset-confirm"
            level="warning"
            decision
            actions={[
              {
                id: "cancel",
                label: props.workflow("ui.actions.cancel"),
                disabled: props.store.busy(),
                run: props.store.cancel
              },
              {
                id: "confirm",
                label: props.workflow("ui.actions.delete"),
                disabled: props.store.busy() || props.store.blocked(),
                danger: true,
                run: () => void props.store.confirm()
              }
            ]}
          >
            {props.text("resetConfirm", {
              selection: preview()
                .areas.map(({ action, count }) => `${props.text(resetLabelKeys[action])} (${count})`)
                .join(", "),
              packages: preview().areas.reduce((sum, area) => sum + area.packages, 0)
            })}
          </StatusMessage>
        )}
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage source="reset-busy" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="reset-error"
          active={Boolean(props.store.pending()) || props.store.refreshFailed()}
          level="error"
          actions={
            props.store.pending() || props.store.refreshFailed()
              ? [
                  {
                    id: "retry",
                    label: props.workflow("ui.common.retry"),
                    disabled: props.store.blocked(),
                    run: () => void props.store.retry()
                  }
                ]
              : []
          }
        >
          {props.text(failure())}
        </StatusMessage>
      </Show>
      <Show when={!props.store.active() && !props.store.error() && props.store.result()}>
        {(result) => (
          <StatusMessage source="reset-result" level="success">
            {props.text("resetDone", {
              selection: result()
                .areas.map(({ action, changed }) => `${props.text(resetLabelKeys[action])} (${changed})`)
                .join(", ")
            })}
          </StatusMessage>
        )}
      </Show>
      <Show when={props.store.empty() && !props.store.active()}>
        <StatusMessage source="reset-empty" level="info">
          {props.text("resetEmpty")}
        </StatusMessage>
      </Show>
    </>
  );
}
