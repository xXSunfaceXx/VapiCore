import { type BundledLanguage } from "../../shared/language";
import { StatusForm } from "../status/StatusForm";
import { StatusMessage } from "../status/Status";
import { Show, createSignal, onCleanup, untrack } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import { ApplicationError, createOperation, unwrap } from "./operation";
import { errorText, type WorkflowText } from "./text";
import { DatabaseFactorInput } from "./DatabaseFactorInput";
import type { DatabaseFactorKind } from "../../shared/application/database-factor-contract";
import { Icon } from "../components/Icon";
import { TotpCodeInput } from "./TotpCodeInput";

export function Unlock(props: {
  bridge: ProfileBridge;
  text: WorkflowText;
  onReady: (status: ProfileStatus) => void;
  status?: Extract<ProfileStatus, { phase: "locked" }>;
  language?: BundledLanguage;
}) {
  const operation = createOperation();
  const [password, setPassword] = createSignal("");
  const [code, setCode] = createSignal("");
  const [needsCode, setNeedsCode] = createSignal(false);
  const [factorKind, setFactorKind] = createSignal<DatabaseFactorKind>(
    untrack(() => props.status?.factor?.kind ?? "none")
  );
  const [factorToken, setFactorToken] = createSignal<string | null>(null);
  const [preparing, setPreparing] = createSignal(false);
  const missingFactor = () => !needsCode() && Boolean(props.status?.factor) && !factorToken();
  const restartFactor = () => {
    setFactorToken(null);
    setFactorKind(props.status?.factor?.kind ?? "none");
    setNeedsCode(false);
  };
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    setPassword("");
    setCode("");
  });
  return (
    <section class="access-content unlock-content" data-flow="unlock">
      <Icon name={needsCode() ? "totpAuthenticator" : "databaseLock"} class="unlock-emblem" />
      <h1>{props.text("unlock")}</h1>
      <Show when={needsCode()}>
        <StatusMessage level="info">{props.text("passwordAccepted")}</StatusMessage>
      </Show>
      <StatusForm
        errorText={props.text("invalidFields")}
        onSubmit={(event) => {
          event.preventDefault();
          if (preparing() || missingFactor()) return;
          void operation.runAction(async () => {
            let result: ProfileStatus;
            try {
              result = await unwrap(
                props.bridge.unlock({
                  password: password(),
                  ...(needsCode() ? { code: code() } : {}),
                  ...(!needsCode() && factorToken() ? { factorToken: factorToken()! } : {})
                })
              );
            } catch (error) {
              if (disposed) return;
              if (
                error instanceof ApplicationError &&
                !["DB_TOTP_INVALID", "DB_TOTP_RATE_LIMITED"].includes(error.code)
              ) {
                if (needsCode()) restartFactor();
                else setFactorToken(null);
              }
              throw error;
            }
            if (disposed) return;
            setCode("");
            if (result.phase === "locked" && result.nextStep === "totp") setNeedsCode(true);
            else {
              setPassword("");
              props.onReady(result);
            }
          });
        }}
      >
        <fieldset disabled={operation.busy()}>
          <Show when={props.status?.factor?.recovery}>
            <p class="field-hint">{props.text("factorRecovery")}</p>
          </Show>
          <Show
            when={!needsCode()}
            fallback={
              <label>
                <span class="security-field-label">
                  <Icon name="totpCode" />
                  {props.text("ui.totp.codeOrRecovery")}
                </span>
                <TotpCodeInput name="unlock-code" allowRecovery value={code()} onInput={setCode} />
              </label>
            }
          >
            <label>
              <span class="security-field-label">
                <Icon name="databaseDecrypt" />
                {props.text("ui.setup.passwordLabel")}
              </span>
              <input
                name="unlock-password"
                placeholder={props.text("passwordPlaceholder")}
                type="password"
                autocomplete="current-password"
                maxLength={256}
                required
                value={password()}
                onInput={(event) => setPassword(event.currentTarget.value)}
              />
            </label>
            <Show when={props.status?.factor}>
              <DatabaseFactorInput
                bridge={props.bridge}
                text={props.text}
                language={props.language ?? "de"}
                kind={factorKind()}
                kinds={props.status?.factor?.kinds}
                recovery={props.status?.factor?.recovery}
                previousKind={props.status?.factor?.previousKind}
                previousKinds={props.status?.factor?.previousKinds}
                hasPublicCertificate={props.status?.factor?.hasPublicCertificate}
                previousHasPublicCertificate={props.status?.factor?.previousHasPublicCertificate}
                preparedToken={factorToken()}
                onKind={setFactorKind}
                onPrepared={setFactorToken}
                onBusy={setPreparing}
              />
            </Show>
          </Show>
          <Show when={operation.error()}>
            {(error) => <StatusMessage level="error">{errorText(error(), props.text)}</StatusMessage>}
          </Show>
          <div class="button-row">
            <Show when={needsCode()}>
              <button
                type="button"
                class="icon-button unlock-back"
                data-unlock-back
                aria-label={props.text("restartUnlock")}
                title={props.text("restartUnlock")}
                onClick={() => {
                  setPassword("");
                  setCode("");
                  restartFactor();
                  operation.clearError();
                }}
              >
                <Icon name="collapse" />
              </button>
            </Show>
            <button type="submit" class="unlock-submit" disabled={preparing() || missingFactor()}>
              {props.text("unlock")}
            </button>
          </div>
        </fieldset>
      </StatusForm>
    </section>
  );
}
