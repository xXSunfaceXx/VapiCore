import { type BundledLanguage } from "../../shared/language";
import { batch, createSignal, createEffect, For, onCleanup, Show, onMount } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import {
  databaseFactorKinds,
  type DatabaseFactorKind
} from "../../shared/application/database-factor-contract";
import { StatusMessage } from "../status/Status";
import { DatabaseFactorInput, databaseFactorIconName, databaseFactorLabelKey } from "./DatabaseFactorInput";
import { Icon } from "../components/Icon";
import { SettingsExplanation } from "../components/SettingsExplanation";
import { ApplicationError, createOperation, isUncertainErrorCode, unwrap } from "./operation";
import { settingsText } from "./settings/text";
import { errorText, type WorkflowText } from "./text";

const methods = ["keyfile", "fido2", "openpgp"] as const;

export function DatabaseFactorExplanation(props: {
  language: BundledLanguage;
  text: WorkflowText;
  keyfile: boolean;
}) {
  return (
    <Show when={props.keyfile}>
      <SettingsExplanation title={settingsText(props.language)("explanation")}>
        <p class="field-hint">{props.text("factorKeyfileAlternative")}</p>
      </SettingsExplanation>
    </Show>
  );
}

export function DatabaseFactorSettings(props: {
  bridge: ProfileBridge;
  text: WorkflowText;
  language: BundledLanguage;
  removal?: boolean;
  onStatus: (status: ProfileStatus) => void;
  onClose: () => void;
  onApplied?: () => void;
  onDirty: (dirty: boolean) => void;
  onCritical: (busy: boolean) => void;
}) {
  const operation = createOperation();
  const [kind, setKind] = createSignal<DatabaseFactorKind>("keyfile");
  const [password, setPassword] = createSignal("");
  const [info, setInfo] = createSignal<Extract<ProfileStatus, { phase: "ready" }>["factor"]>();
  const active = () => databaseFactorKinds(info());
  const [selected, setSelected] = createSignal<ReturnType<typeof databaseFactorKinds>>([]);
  const multiple = () => active().length > 1;
  const removed = () => (multiple() ? active().filter((method) => selected().includes(method)) : active());
  const kept = () => active().filter((method) => !selected().includes(method));
  const methodNames = (kinds: DatabaseFactorKind[]) =>
    new Intl.ListFormat(props.language).format(
      kinds.map((method) => props.text(databaseFactorLabelKey(method)))
    );
  const confirmation = () => {
    if (!props.removal)
      return props.text(kind() === "keyfile" ? "factorAcknowledge" : "factorHardwareAcknowledge");
    if (active().length === 1)
      return props.text("factorRemoveAcknowledge", { method: methodNames(active()) });
    return props.text(
      multiple() && !kept().length ? "factorRemoveAllAcknowledge" : "factorRemoveSelectedAcknowledge"
    );
  };
  const available = () => methods.filter((method) => active().length < 2 || !active().includes(method));
  const [token, setToken] = createSignal<string | null>(null);
  const [acknowledged, setAcknowledged] = createSignal(false);
  const [preparing, setPreparing] = createSignal(false);
  const [pending, setPending] = createSignal<Parameters<ProfileBridge["changeDatabaseFactor"]>[0] | null>(
    null
  );
  let disposed = false;
  let applied = false;
  const reportStep = (step: "opened" | "selected" | "dismissed", method: DatabaseFactorKind) => {
    void props.bridge
      .reportRendererDiagnostic?.({ source: "factor-settings", step, method })
      .catch(() => undefined);
  };
  let removalToken: string | null = null;
  const readInfo = async () => {
    const result = await unwrap(props.bridge.getDatabaseFactor());
    if (disposed) return;
    batch(() => {
      setSelected([]);
      setInfo(result);
      setKind(
        props.removal
          ? "none"
          : (available().find((method) => !active().includes(method)) ?? available()[0] ?? "none")
      );
    });
  };
  onMount(
    () =>
      void operation.runAction(async () => {
        await readInfo();
        if (!disposed) reportStep("opened", kind());
      })
  );
  createEffect(() => props.onDirty(Boolean(password() || token() || pending() || selected().length)));
  createEffect(() => props.onCritical(operation.busy() || preparing() || Boolean(pending())));
  onCleanup(() => {
    disposed = true;
    if (!applied && info()) reportStep("dismissed", kind());
    if (removalToken) void props.bridge.cancelDatabaseFactor({ token: removalToken });
    setPassword("");
    setPending(null);
    props.onCritical(false);
    props.onDirty(false);
  });
  const canConfirm = () =>
    Boolean(
      password() &&
      info()?.revision &&
      (props.removal ? removed().length && !info()?.recovery : token()) &&
      !preparing()
    );
  const apply = () =>
    operation.runAction(async () => {
      if (!pending() && (!canConfirm() || !acknowledged())) return;
      try {
        if (props.removal && !pending() && !token()) {
          const prepared = await unwrap(
            props.bridge.prepareDatabaseFactor({
              kind: "none",
              language: props.language,
              removal: { kinds: removed(), expectedRevision: info()!.revision }
            })
          );
          if (disposed) {
            void props.bridge.cancelDatabaseFactor({ token: prepared.token });
            return;
          }
          removalToken = prepared.token;
          setToken(prepared.token);
        }
        const command = pending() ?? {
          operationId: crypto.randomUUID(),
          token: token()!,
          password: password(),
          expectedRevision: info()!.revision,
          acknowledged: true as const
        };
        setPending(command);
        const result = await unwrap(props.bridge.changeDatabaseFactor(command));
        if (disposed) return;
        applied = true;
        removalToken = null;
        batch(() => {
          setPending(null);
          setPassword("");
          setToken(null);
          props.onStatus(result);
          (props.onApplied ?? props.onClose)();
        });
      } catch (error) {
        if (disposed) return;
        // An ambiguous write may have committed. Retry only the original command.
        if (
          pending() &&
          (!(error instanceof ApplicationError) ||
            isUncertainErrorCode(error.code) ||
            error.code === "DB_FACTOR_FAILED")
        )
          throw error;
        setPending(null);
        setAcknowledged(false);
        if (removalToken) {
          void props.bridge.cancelDatabaseFactor({ token: removalToken });
          removalToken = null;
          setToken(null);
        }
        if (error instanceof ApplicationError && error.code === "DB_FACTOR_CHANGED") {
          if (props.removal) setPassword("");
          setToken(null);
          setInfo(undefined);
          await readInfo();
        }
        throw error;
      }
    });
  return (
    <section data-flow="database-factor-settings">
      <h3 class="security-section-title">
        <Icon name={databaseFactorIconName(props.removal ? (multiple() ? "fido2" : active()[0]) : kind())} />
        {props.text(props.removal ? (multiple() ? "factorRemoveKeys" : "factorRemove") : "factorTitle")}
      </h3>
      <form onSubmit={(event) => event.preventDefault()}>
        <Show
          when={!props.removal || !info()?.recovery}
          fallback={<p class="field-hint">{props.text("factorRemovalRecovery")}</p>}
        >
          <fieldset disabled={operation.busy() || Boolean(pending()) || !info()}>
            <Show when={props.removal && multiple()}>
              <fieldset class="form-frame security-options-group">
                <legend>{props.text("factorRemovalPrompt")}</legend>
                <fieldset class="database-factor-input">
                  <For each={active()}>
                    {(method) => (
                      <label class="check-field factor-card-choice">
                        <input
                          type="checkbox"
                          name="factor-remove"
                          value={method}
                          checked={selected().includes(method)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setSelected((previous) =>
                              checked ? [...previous, method] : previous.filter((item) => item !== method)
                            );
                            operation.clearError();
                            reportStep("selected", method);
                          }}
                        />
                        <span class="security-field-label">
                          <Icon name={databaseFactorIconName(method)} />
                          {props.text(databaseFactorLabelKey(method))}
                        </span>
                      </label>
                    )}
                  </For>
                </fieldset>
                <Show when={removed().length && kept().length}>
                  <p class="field-hint" aria-live="polite">
                    {props.text("factorCheckRetained", { methods: methodNames(kept()) })}
                  </p>
                </Show>
              </fieldset>
            </Show>
            <label>
              {props.text("ui.settings.dbCurrentPassword")}
              <input
                type="password"
                name="factor-password"
                placeholder={props.text("passwordPlaceholder")}
                autocomplete="current-password"
                required
                maxLength={256}
                value={password()}
                onInput={(event) => setPassword(event.currentTarget.value)}
              />
            </label>
            <Show when={!props.removal && available().length > 0}>
              <DatabaseFactorInput
                bridge={props.bridge}
                text={props.text}
                language={props.language}
                kind={kind()}
                kinds={available()}
                enrollment
                preparedToken={token()}
                onKind={(method) => {
                  setKind(method);
                  reportStep("selected", method);
                }}
                onPrepared={setToken}
                onBusy={setPreparing}
              />
              <Show when={active().some((method) => method === kind())}>
                <p class="field-hint">{props.text("factorReplaceHint")}</p>
              </Show>
              <DatabaseFactorExplanation
                language={props.language}
                text={props.text}
                keyfile={kind() === "keyfile" || active().includes("keyfile")}
              />
            </Show>
            <label class="check-field">
              <input
                name="factor-acknowledged"
                type="checkbox"
                disabled={!canConfirm()}
                checked={acknowledged()}
                onChange={(event) => {
                  setAcknowledged(event.currentTarget.checked);
                  if (acknowledged()) void apply();
                }}
              />
              {confirmation()}
            </label>
          </fieldset>
        </Show>
        <div class="button-row">
          <button
            type="button"
            data-factor-action="cancel"
            disabled={operation.busy() || preparing() || Boolean(pending())}
            onClick={() => props.onClose()}
          >
            {props.text("ui.setup.cancelAction")}
          </button>
          <Show when={operation.error() && (pending() || !info())}>
            <button
              type="button"
              data-factor-action="retry"
              disabled={operation.busy()}
              onClick={() => void (pending() ? apply() : operation.runAction(readInfo))}
            >
              {props.text("ui.common.retry")}
            </button>
          </Show>
        </div>
      </form>
      <Show when={operation.error()}>
        {(code) => <StatusMessage level="error">{errorText(code(), props.text)}</StatusMessage>}
      </Show>
    </section>
  );
}
