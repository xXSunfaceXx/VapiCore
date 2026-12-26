import { type BundledLanguage } from "../../shared/language";
import { StatusForm } from "../status/StatusForm";
import { StatusMessage } from "../status/Status";
import { untrack, For, Show, batch, createEffect, createSignal, onCleanup, type Signal } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import type { TotpEnrollment } from "../../shared/totp-contract";
import { DB_PASSWORD_MIN_LENGTH } from "../../shared/constants";
import { createOperation, unwrap } from "./operation";
import { errorText, type WorkflowText } from "./text";
import { TotpSecret } from "./TotpSecret";
import { DatabaseFactorExplanation, DatabaseFactorSettings } from "./DatabaseFactorSettings";
import { SettingsExplanation } from "../components/SettingsExplanation";
import { settingsText } from "./settings/text";
import { Icon } from "../components/Icon";
import { TotpCodeInput } from "./TotpCodeInput";
import { SecurityAction } from "./SecurityAction";
import { databaseFactorLabelKey } from "./DatabaseFactorInput";
import { databaseFactorKinds } from "../../shared/application/database-factor-contract";

export function SecurityPanel(props: {
  certificateUnknown?: Signal<boolean>;
  bridge: ProfileBridge;
  status: Extract<ProfileStatus, { phase: "ready" }>;
  text: WorkflowText;
  onStatus: (status: ProfileStatus) => void;
  onCritical: (critical: boolean) => void;
  onDirty: (dirty: boolean) => void;
  setup?: boolean;
  language?: BundledLanguage;
}) {
  const operation = createOperation();
  const [localUnknown, setLocalUnknown] = createSignal(false);
  const [certificateUnknown, setCertificateUnknown] = untrack(() => props.certificateUnknown) ?? [
    localUnknown,
    setLocalUnknown
  ];
  const refreshCertificate = async () => {
    const current = props.status;
    const updated = await unwrap(props.bridge.getStatus());
    if (!mounted || current !== props.status) return;
    props.onStatus(updated);
    setCertificateUnknown(false);
  };
  const saveCertificate = (enabled: boolean, revision: string) =>
    operation.runAction(async () => {
      const current = props.status;
      try {
        const updated = await unwrap(
          props.bridge.setPortableCertificate({ enabled, expectedRevision: revision })
        );
        if (mounted && current === props.status) props.onStatus(updated);
      } catch (error) {
        // A file replacement can succeed before the reply or directory sync fails.
        if (mounted && current === props.status) {
          setCertificateUnknown(true);
          await refreshCertificate();
        }
        throw error;
      }
    });
  const [mode, setMode] = createSignal<
    "menu" | "totp" | "disableTotp" | "enable" | "change" | "disable" | "factor" | "removeFactor"
  >(untrack(() => (props.setup ? "totp" : "menu")));
  const [password, setPassword] = createSignal("");
  const [newPassword, setNewPassword] = createSignal("");
  const [repeat, setRepeat] = createSignal("");
  const [code, setCode] = createSignal("");
  const [enrollment, setEnrollment] = createSignal<TotpEnrollment | null>(null);
  const [copied, setCopied] = createSignal(false);
  const [prepared, setPrepared] = createSignal<{
    enrollmentId: string;
    activationId: string;
    recoveryCodes: string[];
  } | null>(null);
  const pendingId = () => prepared()?.enrollmentId ?? enrollment()?.enrollmentId;
  let mounted = true;
  const [acknowledged, setAcknowledged] = createSignal(false);
  const [removeConfirmed, setRemoveConfirmed] = createSignal(false);
  const [validation, setValidation] = createSignal("");
  const [factorDirty, setFactorDirty] = createSignal(false);
  const [factorBusy, setFactorBusy] = createSignal(false);
  const [resumeRemoval, setResumeRemoval] = createSignal(false);
  const activeKinds = () => databaseFactorKinds(props.status.factor);
  const hasFactor = () => activeKinds().length > 0 || Boolean(props.status.factor?.recovery);
  const hasConfirmedKey = () => activeKinds().length > 0 && !props.status.factor?.recovery;
  const removeFactorLabel = () =>
    activeKinds().length > 1
      ? "factorRemoveKeys"
      : props.status.factor?.kind === "keyfile"
        ? "factorRemoveKeyfile"
        : "factorRemove";
  const removalLabel = () =>
    props.text(props.status.encrypted ? "removeEncryption" : "backupFinishDecryption");
  const removalPrerequisite = () => mode() === "disable" && (props.status.totp.enabled || hasFactor());
  const factorMode = () => mode() === "factor" || mode() === "removeFactor";
  createEffect(() => props.onCritical(operation.busy() || Boolean(prepared()) || factorBusy()));
  createEffect(() =>
    props.onDirty(
      Boolean(
        password() || newPassword() || repeat() || code() || enrollment() || prepared() || factorDirty()
      )
    )
  );
  onCleanup(() => {
    mounted = false;
    const enrollmentId = pendingId();
    if (enrollmentId) void props.bridge.cancelTotp({ enrollmentId });
    setPassword("");
    setNewPassword("");
    setRepeat("");
    setCode("");
    setEnrollment(null);
    setPrepared(null);
    props.onCritical(false);
    props.onDirty(false);
  });
  const clear = () => {
    setPassword("");
    setNewPassword("");
    setRepeat("");
    setCode("");
    setEnrollment(null);
    setCopied(false);
    setPrepared(null);
    setAcknowledged(false);
    setRemoveConfirmed(false);
    setValidation("");
    setResumeRemoval(false);
    setMode("menu");
  };
  const complete = () => {
    const next = resumeRemoval() ? "disable" : "menu";
    batch(() => {
      clear();
      setMode(next);
    });
  };
  const cancel = () =>
    operation.runAction(async () => {
      const enrollmentId = pendingId();
      if (enrollmentId) await unwrap(props.bridge.cancelTotp({ enrollmentId }));
      if (props.setup) {
        const status = await unwrap(props.bridge.skipTotpSetup());
        clear();
        props.onStatus(status);
      } else {
        const status = prepared() ? await unwrap(props.bridge.getStatus()) : undefined;
        if (!mounted) return;
        clear();
        if (status) props.onStatus(status);
      }
    });
  const submit = () =>
    operation.runAction(async () => {
      setValidation("");
      if (mode() === "enable" || mode() === "change") {
        if (newPassword().length < DB_PASSWORD_MIN_LENGTH) {
          setValidation(props.text("ui.setup.errorPasswordTooShort", { min: DB_PASSWORD_MIN_LENGTH }));
          return;
        }
        if (newPassword() !== repeat()) {
          setValidation(props.text("ui.setup.errorPasswordMismatch"));
          return;
        }
      }
      const pending = enrollment();
      if (pending) {
        const result = await unwrap(
          props.bridge.confirmTotp({ enrollmentId: pending.enrollmentId, code: code() })
        );
        if (!mounted) return;
        setPrepared({ enrollmentId: pending.enrollmentId, ...result });
        setEnrollment(null);
        setCopied(false);
        setPassword("");
        setCode("");
        return;
      }
      if (mode() === "totp") {
        const result = await unwrap(
          props.bridge.beginTotp({
            password: password(),
            ...(props.status.totp.enabled ? { code: code() } : {})
          })
        );
        setPassword("");
        setCode("");
        if (mounted) setEnrollment(result);
        else await props.bridge.cancelTotp({ enrollmentId: result.enrollmentId });
        return;
      }
      let result: ProfileStatus | undefined;
      if (mode() === "disableTotp") {
        const totp = await unwrap(props.bridge.disableTotp({ password: password(), code: code() }));
        result = { ...props.status, totp, totpSetupPending: false };
      }
      if (mode() === "enable")
        result = await unwrap(props.bridge.enableEncryption({ password: newPassword() }));
      if (mode() === "change")
        result = await unwrap(
          props.bridge.changePassword({ currentPassword: password(), newPassword: newPassword() })
        );
      if (mode() === "disable") {
        if (!removeConfirmed() || removalPrerequisite()) return;
        result = await unwrap(props.bridge.disableEncryption({ password: password() }));
      }
      if (result) {
        const status = result;
        batch(() => {
          props.onStatus(status);
          complete();
        });
      }
    });
  const choose = (next: ReturnType<typeof mode>) => {
    clear();
    operation.clearError();
    setMode(next);
  };
  return (
    <section class="security-panel" data-flow="security">
      <h2 class="security-section-title">
        <Icon name="databaseEncrypt" />
        {props.text("security")}
      </h2>
      <Show when={props.status.backupProtectionWarning}>
        <p role="alert">{props.text("protectionWarning")}</p>
      </Show>
      <Show
        when={prepared()}
        fallback={
          <Show
            when={mode() !== "menu"}
            fallback={
              <>
                <fieldset class="form-frame security-options-group">
                  <legend>{props.text("securityPasswordGroup")}</legend>
                  <p>
                    {props.text(
                      props.status.encrypted
                        ? "ui.settings.dbSecurityModeEncrypted"
                        : "ui.settings.dbSecurityModePlain"
                    )}
                  </p>
                  <Show
                    when={props.status.encrypted}
                    fallback={
                      <Show
                        when={props.status.backupProtectionWarning === "disable"}
                        fallback={
                          <button type="button" onClick={() => choose("enable")}>
                            {props.text("enableEncryption")}
                          </button>
                        }
                      >
                        <button type="button" onClick={() => choose("disable")}>
                          {props.text("backupFinishDecryption")}
                        </button>
                      </Show>
                    }
                  >
                    <button type="button" onClick={() => choose("change")}>
                      {props.text("ui.settings.dbPasswordChange")}
                    </button>
                    <button
                      type="button"
                      data-security-action="remove-encryption"
                      onClick={() => choose("disable")}
                    >
                      {props.text("removeEncryption")}
                    </button>
                  </Show>
                </fieldset>
                <Show when={props.status.encrypted}>
                  <fieldset class="form-frame security-options-group">
                    <legend>{props.text("securityAdditionalGroup")}</legend>
                    <div
                      class="security-protection-summary"
                      role="group"
                      aria-label={props.text("factorProtectionTitle")}
                    >
                      <Show when={props.status.factor?.recovery}>
                        <p>{props.text("factorRecovery")}</p>
                      </Show>
                      <Show when={hasConfirmedKey() || props.status.totp.enabled}>
                        <h3>{props.text("factorProtectionTitle")}</h3>
                        <ul>
                          <Show when={hasConfirmedKey()}>
                            <For each={activeKinds()}>
                              {(kind, index) => {
                                const name = () => props.text(databaseFactorLabelKey(kind));
                                return (
                                  <li>
                                    {index() === 0
                                      ? name()
                                      : props.text("factorAlternativeMethod", { method: name() })}
                                  </li>
                                );
                              }}
                            </For>
                          </Show>
                          <Show when={props.status.totp.enabled}>
                            <li>
                              {props.text(hasConfirmedKey() ? "factorAdditionalTotp" : "factorTotpActive")}
                            </li>
                          </Show>
                        </ul>
                      </Show>
                      <Show when={!hasFactor() && !props.status.totp.enabled}>
                        <p>{props.text("factorInactive")}</p>
                      </Show>
                    </div>
                    <Show when={hasConfirmedKey() && activeKinds().includes("openpgp")}>
                      <Show
                        when={!certificateUnknown()}
                        fallback={
                          <>
                            <p role="alert">{props.text("factorCertificateUnknown")}</p>
                            <button
                              type="button"
                              disabled={operation.busy()}
                              onClick={() => void operation.runAction(refreshCertificate)}
                            >
                              {props.text("refresh")}
                            </button>
                          </>
                        }
                      >
                        <label class="check-field">
                          <input
                            type="checkbox"
                            name="portable-public-certificate"
                            checked={Boolean(props.status.factor?.hasPublicCertificate)}
                            disabled={operation.busy()}
                            onChange={(event) => {
                              const enabled = event.currentTarget.checked;
                              const info = props.status.factor;
                              event.currentTarget.checked = Boolean(info?.hasPublicCertificate);
                              if (!info) return;
                              void saveCertificate(enabled, info.revision);
                            }}
                          />
                          {props.text("factorPortableCertificate")}
                        </label>
                      </Show>
                      <p class="field-hint">{props.text("factorPortableCertificatePrivacy")}</p>
                    </Show>
                    <SecurityAction icon="totpAuthenticator">
                      <button type="button" onClick={() => choose("totp")}>
                        {props.text(props.status.totp.enabled ? "ui.totp.change" : "ui.totp.setup")}
                      </button>
                      <Show when={props.status.totp.enabled}>
                        <button type="button" onClick={() => choose("disableTotp")}>
                          {props.text("ui.totp.disable")}
                        </button>
                      </Show>
                    </SecurityAction>
                    <Show when={!props.setup}>
                      <SecurityAction icon="fido">
                        <Show when={activeKinds().length < 3}>
                          <button
                            type="button"
                            data-security-action="factor"
                            onClick={() => choose("factor")}
                          >
                            {props.text("factorTitle")}
                          </button>
                        </Show>
                        <Show when={hasFactor()}>
                          <button
                            type="button"
                            data-security-action="remove-factor"
                            onClick={() => choose("removeFactor")}
                          >
                            {props.text(removeFactorLabel())}
                          </button>
                        </Show>
                      </SecurityAction>
                      <Show when={hasFactor()}>
                        <DatabaseFactorExplanation
                          language={props.language ?? "de"}
                          text={props.text}
                          keyfile={activeKinds().includes("keyfile")}
                        />
                      </Show>
                    </Show>
                  </fieldset>
                </Show>
              </>
            }
          >
            <Show when={removalPrerequisite()}>
              <h3>{props.text("removeEncryption")}</h3>
              <p>{props.text(props.status.totp.enabled ? "ui.totp.disableFirst" : "factorRemoveFirst")}</p>
              <div class="button-row">
                <button type="button" onClick={clear}>
                  {props.text("ui.setup.cancelAction")}
                </button>
                <button
                  type="button"
                  data-security-action="removal-prerequisite"
                  onClick={() => {
                    choose(props.status.totp.enabled ? "disableTotp" : "removeFactor");
                    setResumeRemoval(true);
                  }}
                >
                  {props.text(props.status.totp.enabled ? "ui.totp.disable" : removeFactorLabel())}
                </button>
              </div>
            </Show>
            <Show when={!factorMode() && !removalPrerequisite()}>
              <Show when={mode() === "disable"}>
                <h3>{removalLabel()}</h3>
              </Show>
              <Show when={mode() === "totp"}>
                <SettingsExplanation title={settingsText(props.language ?? "de")("explanation")}>
                  <p>
                    {props.text(props.status.totp.enabled ? "ui.totp.changeHint" : "ui.totp.description")}
                  </p>
                  <p>{props.text("ui.totp.localLimit")}</p>
                </SettingsExplanation>
              </Show>
              <StatusForm
                errorText={props.text("invalidFields")}
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                <fieldset disabled={operation.busy()}>
                  <Show
                    when={enrollment()}
                    fallback={
                      <>
                        <Show when={mode() !== "enable"}>
                          <label>
                            {props.text("ui.settings.dbCurrentPassword")}
                            <input
                              type="password"
                              name="security-password"
                              placeholder={props.text("passwordPlaceholder")}
                              autocomplete="current-password"
                              maxLength={256}
                              required
                              value={password()}
                              onInput={(event) => setPassword(event.currentTarget.value)}
                            />
                          </label>
                        </Show>
                        <Show when={mode() === "enable" || mode() === "change"}>
                          <SettingsExplanation title={settingsText(props.language ?? "de")("explanation")}>
                            <p id="security-password-hint" class="field-hint">
                              {props.text("setupPasswordHint")}
                            </p>
                          </SettingsExplanation>
                          <label>
                            {props.text("ui.settings.dbNewPassword")}
                            <input
                              type="password"
                              autocomplete="new-password"
                              aria-describedby="security-password-hint"
                              maxLength={256}
                              required
                              value={newPassword()}
                              placeholder={props.text("ui.settings.dbNewPassword")}
                              onInput={(event) => setNewPassword(event.currentTarget.value)}
                            />
                          </label>
                          <label>
                            {props.text("ui.settings.dbRepeatPassword")}
                            <input
                              type="password"
                              autocomplete="new-password"
                              aria-describedby="security-password-hint"
                              maxLength={256}
                              required
                              value={repeat()}
                              placeholder={props.text("ui.setup.passwordRepeatLabel")}
                              onInput={(event) => setRepeat(event.currentTarget.value)}
                            />
                          </label>
                        </Show>
                        <Show when={mode() === "disable"}>
                          <label class="check-field">
                            <input
                              type="checkbox"
                              name="security-remove-confirmed"
                              required
                              checked={removeConfirmed()}
                              onChange={(event) => setRemoveConfirmed(event.currentTarget.checked)}
                            />
                            {props.status.encrypted ? props.text("confirmRemoval") : removalLabel()}
                          </label>
                        </Show>
                      </>
                    }
                  >
                    {(pending) => (
                      <>
                        <p>{props.text("ui.totp.scan")}</p>
                        <TotpSecret
                          enrollment={pending()}
                          text={props.text}
                          busy={operation.busy()}
                          onCopy={(confirm) =>
                            void operation.runAction(async () => {
                              await unwrap(
                                props.bridge.copyTotpSecret({ enrollmentId: pending().enrollmentId })
                              );
                              setCopied(true);
                              confirm?.();
                            })
                          }
                        />
                      </>
                    )}
                  </Show>
                  <Show
                    when={
                      enrollment() ||
                      mode() === "disableTotp" ||
                      (mode() === "totp" && props.status.totp.enabled)
                    }
                  >
                    <label>
                      <span class="security-field-label">
                        <Icon name="totpCode" />
                        {props.text(enrollment() ? "ui.totp.code" : "ui.totp.codeOrRecovery")}
                      </span>
                      <TotpCodeInput
                        name="security-code"
                        allowRecovery={!enrollment()}
                        value={code()}
                        onInput={setCode}
                      />
                    </label>
                  </Show>
                  <Show when={validation()}>
                    <StatusMessage level="error">{validation()}</StatusMessage>
                  </Show>
                  <div class="button-row">
                    <button type="button" onClick={() => void cancel()}>
                      {props.text(props.setup ? "ui.totp.setupLater" : "ui.setup.cancelAction")}
                    </button>
                    <button type="submit">
                      {mode() === "disable" ? removalLabel() : props.text("ui.setup.nextAction")}
                    </button>
                  </div>
                </fieldset>
              </StatusForm>
            </Show>
            <Show when={factorMode() && !props.setup}>
              <DatabaseFactorSettings
                bridge={props.bridge}
                text={props.text}
                language={props.language ?? "de"}
                removal={mode() === "removeFactor"}
                onStatus={props.onStatus}
                onClose={clear}
                onApplied={complete}
                onDirty={setFactorDirty}
                onCritical={setFactorBusy}
              />
            </Show>
          </Show>
        }
      >
        <p>{props.text("ui.totp.recoveryHint")}</p>
        <SettingsExplanation title={settingsText(props.language ?? "de")("explanation")}>
          <p>{props.text("totpRecoveryBackup")}</p>
        </SettingsExplanation>
        <ul class="recovery-codes">
          <For each={prepared()?.recoveryCodes}>
            {(entry) => (
              <li>
                <code>{entry}</code>
              </li>
            )}
          </For>
        </ul>
        <label class="check-field">
          <input
            type="checkbox"
            checked={acknowledged()}
            onChange={(event) => setAcknowledged(event.currentTarget.checked)}
          />
          {props.text("ui.totp.codesSaved")}
        </label>
        <div class="button-row">
          <button type="button" disabled={operation.busy()} onClick={() => void cancel()}>
            {props.text("ui.setup.cancelAction")}
          </button>
          <button
            type="button"
            data-security-action="activate-totp"
            disabled={!acknowledged() || operation.busy()}
            onClick={() =>
              void operation.runAction(async () => {
                const current = prepared();
                if (!current || !acknowledged()) return;
                const totp = await unwrap(
                  props.bridge.activateTotp({
                    enrollmentId: current.enrollmentId,
                    activationId: current.activationId,
                    recoveryCodesSaved: true
                  })
                );
                if (!mounted) return;
                batch(() => {
                  clear();
                  props.onStatus({ ...props.status, totp, totpSetupPending: false });
                });
              })
            }
          >
            {props.text("ui.totp.activate")}
          </button>
        </div>
      </Show>
      <Show when={operation.error()}>
        {(code) => <StatusMessage level="error">{errorText(code(), props.text)}</StatusMessage>}
      </Show>
      <Show when={copied()}>
        <StatusMessage level="success">{props.text("totpSecretCopied")}</StatusMessage>
      </Show>
    </section>
  );
}
