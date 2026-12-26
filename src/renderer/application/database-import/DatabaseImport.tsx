import { type BundledLanguage } from "../../../shared/language";
import type { UiThemePreference } from "../../../shared/ui-theme";
import { Show, createEffect, createSignal, onCleanup, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../../shared/application/profile-contract";
import texts from "../../../shared/application/database-import-texts.json";
import { translate } from "../../translations/runtime";
import { StatusForm } from "../../status/StatusForm";
import { StatusMessage } from "../../status/Status";
import { createDatabaseImportStore } from "./store";
import { DatabaseFactorInput } from "../DatabaseFactorInput";
import { errorText, workflowText } from "../text";

export function DatabaseImport(props: {
  bridge: ProfileBridge;
  language: BundledLanguage;
  theme: UiThemePreference;
  blocked: boolean;
  chooseLabel?: string;
  onActive: (active: boolean) => void;
  onReady: (status: ProfileStatus) => void;
}) {
  const [factorBusy, setFactorBusy] = createSignal(false);
  const store = createDatabaseImportStore(
    untrack(() => props.bridge),
    () => props.blocked,
    (value) => props.onReady(value)
  );
  const text = (key: keyof typeof texts.en, values: Record<string, string> = {}) =>
    translate(texts, "database-import", props.language, key, values);
  createEffect(() => props.onActive(store.active()));
  onCleanup(() => props.onActive(false));
  const failureText = () => {
    if (store.pending()) return text("pending");
    const error = store.error();
    if (error?.startsWith("DB_FACTOR_")) return errorText(error, workflowText(props.language));
    switch (error) {
      case "DB_IMPORT_BUSY":
        return text("busyFile");
      case "DB_IMPORT_CHANGED":
        return text("changed");
      case "DB_IMPORT_LIMIT":
        return text("limit");
      case "DB_IMPORT_UNSAFE":
        return text("unsafe");
      case "PROFILE_INVALID_PASSWORD_OR_DAMAGED":
        return text("passwordFailed");
      case "PROFILE_INCOMPATIBLE":
        return text("incompatible");
      default:
        return text("failed");
    }
  };
  return (
    <section class="database-section" data-flow="database-import">
      <Show
        when={store.preview()}
        fallback={
          <button
            type="button"
            disabled={store.busy() || props.blocked}
            onClick={() => void store.pick(props.language)}
          >
            {props.chooseLabel ?? text("choose")}
          </button>
        }
      >
        {(preview) => (
          <StatusForm
            errorText={text("passwordRequired")}
            onSubmit={(event) => {
              event.preventDefault();
              store.requestConfirmation();
            }}
          >
            <fieldset
              disabled={store.busy() || Boolean(store.pending()) || store.confirming() || props.blocked}
            >
              <p class="field-hint">{text("selected", { name: preview().name })}</p>
              <p class="field-hint">{text("hint")}</p>
              <Show when={preview().encrypted}>
                <label>
                  {text("password")}
                  <input
                    type="password"
                    name="database-import-password"
                    placeholder={workflowText(props.language)("passwordPlaceholder")}
                    autocomplete="current-password"
                    required
                    maxLength={256}
                    value={store.password()}
                    onInput={(event) => store.setPassword(event.currentTarget.value)}
                  />
                </label>
              </Show>
              <Show when={preview().factor}>
                {(factor) => {
                  const [kind, setKind] = createSignal(untrack(factor).kind);
                  return (
                    <DatabaseFactorInput
                      bridge={props.bridge}
                      text={workflowText(props.language)}
                      language={props.language}
                      kind={kind()}
                      kinds={factor().kinds}
                      recovery={factor().recovery}
                      previousKind={factor().previousKind}
                      previousKinds={factor().previousKinds}
                      hasPublicCertificate={factor().hasPublicCertificate}
                      previousHasPublicCertificate={factor().previousHasPublicCertificate}
                      sourceToken={preview().token}
                      preparedToken={store.factorToken()}
                      onBusy={setFactorBusy}
                      onKind={setKind}
                      onPrepared={store.setFactorToken}
                    />
                  );
                }}
              </Show>
              <div class="button-row">
                <button type="button" onClick={() => void store.cancel()}>
                  {text("cancel")}
                </button>
                <button
                  type="submit"
                  disabled={factorBusy() || Boolean(preview().factor && !store.factorToken())}
                >
                  {text("import")}
                </button>
              </div>
            </fieldset>
          </StatusForm>
        )}
      </Show>
      <Show when={store.confirming()}>
        <StatusMessage
          source="database-import-confirm"
          decision
          level="warning"
          actions={[
            { id: "cancel", label: text("cancel"), run: store.dismissConfirmation },
            {
              id: "import",
              label: text("import"),
              disabled: store.busy() || props.blocked,
              run: () => void store.confirm(props.language, props.theme)
            }
          ]}
        >
          {text("confirm", { name: store.preview()!.name })}
        </StatusMessage>
      </Show>
      <Show when={store.busy()}>
        <StatusMessage source="database-import-busy" active level="info">
          {text("busy")}
        </StatusMessage>
      </Show>
      <Show when={store.error() && !store.busy()}>
        <StatusMessage
          source="database-import-error"
          active={Boolean(store.pending())}
          level="error"
          actions={[{ id: "retry", label: text("retry"), run: () => void store.retry() }]}
        >
          {failureText()}
        </StatusMessage>
      </Show>
    </section>
  );
}
