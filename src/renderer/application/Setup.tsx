import "./setup-appearance.css";
import { featureText } from "./features/text";
import { locationText } from "./location/text";
import { DatabaseImport } from "./database-import/DatabaseImport";
import {
  normalizeDatabaseFileName,
  databaseFileNameSchema,
  DEFAULT_DATABASE_FILENAME
} from "../../shared/application/database-file-contract";
import { databaseFileText } from "./database-file/text";
import { createLocationStore } from "./location/store";
import { LocationStatus } from "./location/LocationStatus";
import { ProfileLocation } from "./location/ProfileLocation";
import type { ScalePreferences } from "../../shared/application/scale-contract";
import { StatusForm } from "../status/StatusForm";
import { StatusMessage } from "../status/Status";
import { For, Show, createSignal, createEffect, onCleanup, untrack } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus, ProfileSetup } from "../../shared/application/profile-contract";
import { DB_PASSWORD_MIN_LENGTH } from "../../shared/constants";
import { createOperation, unwrap } from "./operation";
import { errorText, type WorkflowText } from "./text";
import { createSetupTotpStore } from "./setup-totp";
import { TotpSecret } from "./TotpSecret";
import { TotpCodeInput } from "./TotpCodeInput";
import { Icon } from "../components/Icon";
import { SettingsHeadingContent } from "../components/SettingsHeadingContent";
import { SettingsExplanation } from "../components/SettingsExplanation";
import { settingsText } from "./settings/text";

export function Setup(props: {
  bridge: ProfileBridge;
  text: WorkflowText;
  language: ProfileSetup["language"];
  theme: ProfileSetup["theme"];
  uiScale?: ScalePreferences;
  recovery?: Extract<ProfileStatus, { phase: "setup-required" }>["recovery"];
  onReady: (status: ProfileStatus) => void;
  onBusy: (busy: boolean) => void;
}) {
  const operation = createOperation();
  const chooseLocation = () => props.recovery === "missing-directory" || props.recovery === "older-schema";
  const [databaseFileName, setDatabaseFileName] = createSignal(DEFAULT_DATABASE_FILENAME);
  const fileText = () => databaseFileText(props.language);
  const [step, setStep] = createSignal(0);
  const [encrypted, setEncrypted] = createSignal(false);
  const [password, setPassword] = createSignal("");
  const [repeat, setRepeat] = createSignal("");
  const totp = createSetupTotpStore(untrack(() => props.bridge));
  const [invalid, setInvalid] = createSignal("");
  const [importActive, setImportActive] = createSignal(false);
  const [features, setFeatures] = createSignal({
    networkEnabled: false,
    inventoryAutomationEnabled: false,
    packageManagementEnabled: false,
    recipePackageManagementEnabled: false,
    statisticsEnabled: false,
    aromaMapEnabled: false
  });
  const location = createLocationStore(
    untrack(() => props.bridge),
    () => operation.busy() || totp.busy() || totp.enabled() || importActive() || step() !== 0,
    (status) => props.onReady(status),
    () => props.theme
  );
  createEffect(() => props.onBusy(operation.busy() || totp.busy() || location.active() || importActive()));
  onCleanup(() => {
    props.onBusy(false);
    setPassword("");
    setRepeat("");
  });
  const next = async () => {
    setInvalid("");
    try {
      if (!databaseFileName().trim()) throw new Error();
      setDatabaseFileName(databaseFileNameSchema.parse(normalizeDatabaseFileName(databaseFileName())));
    } catch {
      setInvalid(fileText()("invalid"));
      return;
    }
    if (encrypted() && password().length < DB_PASSWORD_MIN_LENGTH) {
      setInvalid(props.text("ui.setup.errorPasswordTooShort", { min: DB_PASSWORD_MIN_LENGTH }));
      return;
    }
    if (encrypted() && password() !== repeat()) {
      setInvalid(props.text("ui.setup.errorPasswordMismatch"));
      return;
    }
    if (totp.enabled() && !totp.prepared()) {
      await totp.confirm();
      return;
    }
    if (!totp.ready()) {
      setInvalid(props.text("ui.totp.enrollmentExpired"));
      return;
    }
    setStep(1);
  };
  const submit = () =>
    operation.runAction(async () => {
      props.onBusy(true);
      try {
        if (!totp.ready()) {
          setStep(0);
          setInvalid(props.text("ui.totp.enrollmentExpired"));
          return;
        }
        const result = await unwrap(
          props.bridge.setup({
            databaseFileName: databaseFileName(),
            ...features(),
            language: props.language,
            theme: props.theme,
            ...(props.uiScale ? { uiScale: props.uiScale } : {}),
            protection: encrypted() ? { mode: "encrypted", password: password() } : { mode: "plain" },
            totpSetupAfterSetup: false,
            ...(encrypted() && totp.enabled() ? { totpEnrollmentId: totp.prepared()!.enrollmentId } : {})
          })
        );
        setPassword("");
        setRepeat("");
        props.onReady(result);
      } finally {
        props.onBusy(false);
      }
    });
  return (
    <section class="access-content setup-content" data-flow="setup">
      <Show when={step() === 0}>
        <img class="setup-logo" src={`${import.meta.env.BASE_URL}vapicore.svg`} alt="" />
        <h1>{props.text("setupWelcome")}</h1>
        <p class="setup-introduction">
          <Show
            when={chooseLocation()}
            fallback={
              <>
                {props.text("setupDirectoryIntro")}
                <br />
                {props.text("setupPortableHint")}
              </>
            }
          >
            {locationText(props.language)(
              props.recovery === "older-schema" ? "olderSchemaHelp" : "missingDirectoryHelp"
            )}
          </Show>
        </p>
      </Show>
      <Show when={props.recovery}>
        <StatusMessage source="missing-database" level="warning">
          {locationText(props.language)(chooseLocation() ? "missingDirectory" : "missingDatabase")}
        </StatusMessage>
      </Show>
      <Show when={step() === 0}>
        <ProfileLocation
          bridge={props.bridge}
          language={props.language}
          selection={location}
          compact
          chooseDatabase={chooseLocation()}
          chooseLabel={props.text("setupChooseDirectory")}
        />
        <LocationStatus store={location} language={props.language} />
        <Show when={!chooseLocation()}>
          <DatabaseImport
            bridge={props.bridge}
            language={props.language}
            theme={props.theme}
            blocked={operation.busy() || totp.busy() || totp.enabled() || location.active()}
            chooseLabel={props.text("setupChooseDatabase")}
            onActive={setImportActive}
            onReady={props.onReady}
          />
        </Show>
      </Show>
      <Show when={!chooseLocation()}>
        <StatusForm
          errorText={props.text("invalidFields")}
          onSubmit={(event) => {
            event.preventDefault();
            if (step() === 0) void next();
            else void submit();
          }}
        >
          <fieldset disabled={operation.busy() || totp.busy() || location.active() || importActive()}>
            <Show
              when={step() === 0}
              fallback={
                <>
                  <h2 class="setup-functions-heading">
                    <SettingsHeadingContent icon="tabSettings">
                      {props.text("ui.setup.functionsTitle")}
                    </SettingsHeadingContent>
                  </h2>
                  <For
                    each={
                      [
                        ["networkEnabled", "network", "networkHint"],
                        [
                          "inventoryAutomationEnabled",
                          "ui.setup.inventorySystemToggle",
                          "ui.setup.inventorySystemHint"
                        ],
                        [
                          "packageManagementEnabled",
                          "ui.setup.packageManagementToggle",
                          "ui.setup.packageManagementHint"
                        ],
                        [
                          "recipePackageManagementEnabled",
                          "ui.setup.recipePackageManagementToggle",
                          "ui.setup.recipePackageManagementHint"
                        ],
                        ["statisticsEnabled", "ui.setup.statisticsToggle", "ui.setup.statisticsHint"],
                        ["aromaMapEnabled", "aromaMapToggle", "aromaMapHint"]
                      ] as const
                    }
                  >
                    {([key, label, hint]) => (
                      <div class="feature-choice">
                        <label>
                          <input
                            type="checkbox"
                            name={key}
                            checked={features()[key]}
                            onChange={(event) =>
                              setFeatures((previous) => ({
                                ...previous,
                                [key]: event.currentTarget.checked
                              }))
                            }
                          />
                          {key === "aromaMapEnabled" ? featureText(props.language)(label) : props.text(label)}
                        </label>
                        <p>
                          {key === "aromaMapEnabled" ? featureText(props.language)(hint) : props.text(hint)}
                        </p>
                      </div>
                    )}
                  </For>
                  <p>{props.text("ui.setup.functionsSettingsHint")}</p>
                </>
              }
            >
              <h2 class="setup-new-database">
                <SettingsHeadingContent icon="userDatabase">
                  {props.text("setupNewDatabase")}
                </SettingsHeadingContent>
              </h2>
              <label>
                {props.text("setupDatabaseName")}
                <input
                  name="setup-database-file"
                  placeholder={DEFAULT_DATABASE_FILENAME}
                  maxLength={120}
                  value={databaseFileName()}
                  onInput={(event) => setDatabaseFileName(event.currentTarget.value)}
                />
              </label>
              <h3 class="setup-password-heading" id="setup-password-heading">
                <SettingsHeadingContent icon="databaseEncrypt">
                  {props.text("ui.setup.passwordLabel")}
                </SettingsHeadingContent>
              </h3>
              <label class="check-field">
                <input
                  type="checkbox"
                  name="setup-encryption"
                  checked={encrypted()}
                  onChange={(event) => {
                    setEncrypted(event.currentTarget.checked);
                    setPassword("");
                    setRepeat("");
                    totp.reset();
                    setInvalid("");
                  }}
                />
                {props.text("ui.setup.encryptionToggle")}
              </label>
              <Show when={encrypted()}>
                <SettingsExplanation title={settingsText(props.language)("explanation")}>
                  <p id="setup-password-hint" class="field-hint" data-setup-password-hint>
                    {props.text("setupPasswordHint")}
                  </p>
                </SettingsExplanation>
                <label>
                  <input
                    name="setup-password"
                    placeholder={props.text("passwordPlaceholder")}
                    type="password"
                    aria-labelledby="setup-password-heading"
                    aria-describedby="setup-password-hint"
                    autocomplete="new-password"
                    maxLength={256}
                    required
                    value={password()}
                    onInput={(event) => setPassword(event.currentTarget.value)}
                  />
                </label>
                <label>
                  {props.text("ui.setup.passwordRepeatLabel")}
                  <input
                    name="setup-repeat"
                    placeholder={props.text("ui.setup.passwordRepeatLabel")}
                    type="password"
                    aria-describedby="setup-password-hint"
                    autocomplete="new-password"
                    maxLength={256}
                    required
                    value={repeat()}
                    onInput={(event) => setRepeat(event.currentTarget.value)}
                  />
                </label>
                <h3 class="setup-totp-heading">
                  <SettingsHeadingContent icon="totpAuthenticator">
                    {props.text("ui.totp.setup")}
                  </SettingsHeadingContent>
                </h3>
                <div class="feature-choice">
                  <label>
                    <input
                      type="checkbox"
                      name="setup-totp"
                      checked={totp.enabled()}
                      onChange={(event) => (event.currentTarget.checked ? void totp.begin() : totp.reset())}
                    />
                    {props.text("setupTotp")}
                  </label>
                  <Show when={totp.enabled()}>
                    <p>{props.text("setupTotpHint")}</p>
                  </Show>
                </div>
                <Show when={totp.enabled()}>
                  <Show
                    when={!totp.prepared()}
                    fallback={
                      <div class="setup-totp-recovery">
                        <p>{props.text("setupRecoveryHint")}</p>
                        <ul class="recovery-codes">
                          <For each={totp.prepared()!.recoveryCodes}>
                            {(value) => (
                              <li>
                                <code>{value}</code>
                              </li>
                            )}
                          </For>
                        </ul>
                        <label class="check-field">
                          <input
                            type="checkbox"
                            role="switch"
                            name="setup-recovery-saved"
                            checked={totp.acknowledged()}
                            onChange={(event) => totp.setAcknowledged(event.currentTarget.checked)}
                          />
                          {props.text("ui.totp.codesSaved")}
                        </label>
                      </div>
                    }
                  >
                    <Show when={totp.enrollment()}>
                      {(enrollment) => (
                        <>
                          <TotpSecret
                            enrollment={enrollment()}
                            text={props.text}
                            busy={totp.busy()}
                            showLabelIcon={false}
                            onCopy={(confirm) => void totp.copy(confirm)}
                          />
                          <label>
                            {props.text("ui.totp.code")}
                            <TotpCodeInput
                              name="setup-totp-code"
                              value={totp.code()}
                              onInput={totp.setCode}
                            />
                          </label>
                        </>
                      )}
                    </Show>
                  </Show>
                  <Show
                    when={
                      !totp.enrollment() ||
                      totp.error() === "DB_TOTP_ENROLLMENT_EXPIRED" ||
                      invalid() === props.text("ui.totp.enrollmentExpired")
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setInvalid("");
                        void totp.begin();
                      }}
                    >
                      {props.text("setupTotpRetry")}
                    </button>
                  </Show>
                </Show>
              </Show>
            </Show>
            <Show when={invalid()}>
              <StatusMessage level="error">{invalid()}</StatusMessage>
            </Show>
            <Show when={operation.error()}>
              {(code) => <StatusMessage level="error">{errorText(code(), props.text)}</StatusMessage>}
            </Show>
            <Show when={totp.error()}>
              {(code) => <StatusMessage level="error">{errorText(code(), props.text)}</StatusMessage>}
            </Show>
            <Show when={totp.copied()}>
              <StatusMessage level="success">{props.text("totpSecretCopied")}</StatusMessage>
            </Show>
            <div class="button-row setup-actions">
              <Show when={step() > 0}>
                <button
                  type="button"
                  class="icon-button setup-back"
                  aria-label={props.text("ui.setup.backAction")}
                  title={props.text("ui.setup.backAction")}
                  onClick={() => setStep(step() - 1)}
                >
                  <Icon name="collapse" />
                </button>
              </Show>
              <button
                type="submit"
                class="setup-submit"
                disabled={Boolean(step() === 0 && totp.prepared() && !totp.acknowledged())}
              >
                {props.text(step() === 0 ? "ui.setup.nextAction" : "ui.setup.startAction")}
              </button>
            </div>
          </fieldset>
        </StatusForm>
      </Show>
    </section>
  );
}
