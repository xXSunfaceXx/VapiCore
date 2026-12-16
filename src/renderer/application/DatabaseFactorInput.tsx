import { type BundledLanguage } from "../../shared/language";
import { createSignal, For, Show, onCleanup, untrack } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type {
  DatabaseCardIssue,
  DatabaseFactorKind
} from "../../shared/application/database-factor-contract";
import { StatusMessage } from "../status/Status";
import { ApplicationError, createOperation, unwrap } from "./operation";
import { errorText, type WorkflowText } from "./text";
import { Icon, type IconName } from "../components/Icon";
import { createSelectBinding } from "../components/createSelectBinding";

export function databaseFactorIconName(kind?: DatabaseFactorKind): IconName {
  return kind === "fido2" ? "fido" : kind === "openpgp" ? "openpgp" : "keyfile";
}

const factorLabels = {
  none: "factorNone",
  keyfile: "factorKeyfile",
  fido2: "factorFido",
  openpgp: "factorPgp"
} as const;
export const databaseFactorLabelKey = (kind: DatabaseFactorKind) => factorLabels[kind];
const enrollmentKinds = ["keyfile", "fido2", "openpgp"] as const;
const cardMessages = {
  "missing-certificate": "factorCertificateMissing",
  "unusable-key": "factorPgpUnusable",
  "reader-error": "factorPgpReader"
} as const satisfies Record<DatabaseCardIssue, string>;

export function DatabaseFactorInput(props: {
  bridge: ProfileBridge;
  text: WorkflowText;
  language: BundledLanguage;
  kind: DatabaseFactorKind;
  kinds?: readonly DatabaseFactorKind[];
  enrollment?: boolean;
  recovery?: boolean;
  previousKind?: DatabaseFactorKind;
  previousKinds?: readonly DatabaseFactorKind[];
  hasPublicCertificate?: boolean;
  previousHasPublicCertificate?: boolean;
  sourceToken?: string;
  disabled?: boolean;
  preparedToken?: string | null;
  onBusy: (busy: boolean) => void;
  onKind: (kind: DatabaseFactorKind) => void;
  onPrepared: (token: string | null) => void;
}) {
  const operation = createOperation();
  const [hardwarePending, setHardwarePending] = createSignal(false);
  const [createFile, setCreateFile] = createSignal(false);
  const [includeCertificate, setIncludeCertificate] = createSignal(true);
  const [cards, setCards] = createSignal<{ fingerprint: string }[]>([]);
  const [fingerprint, setFingerprint] = createSignal("");
  const [token, setToken] = createSignal<string | null>(null);
  const [cardScanIssue, setCardScanIssue] = createSignal<
    "factorPgpUnavailable" | "factorPgpNoCard" | (typeof cardMessages)[DatabaseCardIssue]
  >();
  const [imported, setImported] = createSignal(false);
  const [previous, setPrevious] = createSignal(false);
  const useStored = () =>
    !props.enrollment &&
    props.kind === "openpgp" &&
    (previous() ? props.previousHasPublicCertificate : props.hasPublicCertificate);
  const importCertificate = async (stored: boolean) => {
    const result = await unwrap(
      props.bridge.importOpenPgpCertificate({
        language: props.language,
        ...(props.sourceToken && { sourceToken: props.sourceToken }),
        ...(props.recovery && { previous: previous() }),
        ...(stored && { useStored: true as const })
      })
    );
    if (!result) throw new ApplicationError("DB_FACTOR_CANCELLED");
    return result;
  };
  const initialKind = untrack(() => props.kind);
  const methods = () =>
    previous()
      ? (props.previousKinds ?? [props.previousKind!])
      : (props.kinds ?? (props.enrollment ? enrollmentKinds : [initialKind]));
  const methodLabel = () => props.text(props.enrollment ? "factorTitle" : "factorUnlockMethod");
  const prepared = () => (props.preparedToken === undefined ? token() : props.preparedToken);
  let disposed = false;
  const reset = () => {
    const previous = token();
    if (previous) void props.bridge.cancelDatabaseFactor({ token: previous });
    setToken(null);
    props.onPrepared(null);
    setCardScanIssue(undefined);
    setImported(false);
    operation.clearError();
  };
  onCleanup(() => {
    disposed = true;
    untrack(reset);
    props.onBusy(false);
  });
  const runAction = (perform: () => Promise<void>) =>
    operation.runAction(async () => {
      props.onBusy(true);
      try {
        await perform();
      } finally {
        setHardwarePending(false);
        props.onBusy(false);
      }
    });
  const scanCards = async (preferred?: string) => {
    const result = await unwrap(props.bridge.getDatabaseFactorCapabilities());
    if (disposed) return;
    setCards(result.cards);
    setCardScanIssue(
      !result.openpgp
        ? "factorPgpUnavailable"
        : result.cardIssue
          ? cardMessages[result.cardIssue]
          : result.cards.length
            ? undefined
            : "factorPgpNoCard"
    );
    setFingerprint(
      result.cards.find((card) => card.fingerprint === preferred)?.fingerprint ??
        (result.cards.length === 1 ? result.cards[0]!.fingerprint : "")
    );
  };
  return (
    <fieldset class="database-factor-input" disabled={props.disabled || operation.busy()}>
      <Show when={props.enrollment || methods().length > 1}>
        <label>
          <span class="security-field-label">
            <Show when={props.kind !== "none"}>
              <Icon name={databaseFactorIconName(props.kind)} />
            </Show>
            {methodLabel()}
          </span>
          <select
            name="factor-kind"
            aria-label={methodLabel()}
            ref={createSelectBinding(() => props.kind, methods)}
            onChange={(event) => {
              reset();
              setCards([]);
              setFingerprint("");
              props.onKind(event.currentTarget.value as DatabaseFactorKind);
            }}
          >
            <For each={methods()}>
              {(kind) => <option value={kind}>{props.text(databaseFactorLabelKey(kind))}</option>}
            </For>
          </select>
        </label>
      </Show>
      <Show when={props.recovery && props.previousKind !== undefined}>
        <label class="check-field">
          <input
            type="checkbox"
            checked={previous()}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              reset();
              setPrevious(checked);
              props.onKind(checked ? props.previousKind! : (props.kinds?.[0] ?? initialKind));
            }}
          />
          {props.text("factorPrevious")}
        </label>
      </Show>
      <Show when={!props.enrollment && methods().length === 1}>
        <p class="security-field-label">
          <Show when={props.kind !== "none"}>
            <Icon name={databaseFactorIconName(props.kind)} />
          </Show>
          {props.text(databaseFactorLabelKey(props.kind))}
        </p>
      </Show>
      <Show when={props.kind === "keyfile" && props.enrollment}>
        <label class="check-field">
          <input
            name="factor-create-file"
            type="checkbox"
            checked={createFile()}
            onChange={(event) => {
              reset();
              setCreateFile(event.currentTarget.checked);
            }}
          />
          {props.text("factorCreate")}
        </label>
      </Show>
      <Show when={props.kind === "fido2"}>
        <p class="field-hint">{props.text(props.enrollment ? "factorFidoEnrollHint" : "factorFidoHint")}</p>
        <Show when={props.enrollment && navigator.userAgent.includes("Windows NT")}>
          <p class="field-hint">{props.text("factorWindowsCredential")}</p>
        </Show>
      </Show>
      <Show when={props.kind === "openpgp" && props.enrollment}>
        <p class="field-hint">{props.text("factorPgpHint")}</p>
        <label class="check-field">
          <input
            type="checkbox"
            name="include-public-certificate"
            checked={includeCertificate()}
            onChange={(event) => {
              if (prepared()) reset();
              setIncludeCertificate(event.currentTarget.checked);
            }}
          />
          {props.text("factorPortableCertificate")}
        </label>
        <p class="field-hint">{props.text("factorPortableCertificatePrivacy")}</p>
        <button
          type="button"
          onClick={() =>
            void runAction(async () => {
              reset();
              setCards([]);
              setFingerprint("");
              await scanCards();
            })
          }
        >
          {props.text("factorDevices")}
        </button>
        <For each={cards()}>
          {(card) => (
            <label class="check-field factor-card-choice">
              <input
                type="radio"
                name="factor-card"
                checked={fingerprint() === card.fingerprint}
                onChange={() => {
                  reset();
                  setFingerprint(card.fingerprint);
                }}
              />
              <code dir="ltr">{card.fingerprint.match(/.{1,4}/g)?.join(" ")}</code>
            </label>
          )}
        </For>
      </Show>
      <Show
        when={
          props.kind === "openpgp" &&
          !prepared() &&
          (!props.enrollment || cardScanIssue() === "factorCertificateMissing")
        }
      >
        <Show when={useStored()}>
          <p class="field-hint">{props.text("factorPortableCertificateUnlock")}</p>
        </Show>
        <Show when={cardScanIssue() === "factorCertificateMissing"}>
          <p class="field-hint">{props.text("factorCertificateMissing")}</p>
        </Show>
        <Show when={!useStored() || operation.error()}>
          <button
            type="button"
            onClick={() =>
              void runAction(async () => {
                const result = await importCertificate(false);
                if (disposed) return;
                reset();
                setImported(true);
                if (props.enrollment) await scanCards(result);
              })
            }
          >
            {props.text("factorCertificateChoose")}
          </button>
        </Show>
      </Show>
      <Show when={imported()}>
        <p class="field-hint" role="status">
          {props.text("factorCertificateImported")}
        </p>
      </Show>
      <button
        type="button"
        data-factor-action="prepare"
        disabled={Boolean(prepared()) || (props.kind === "openpgp" && props.enrollment && !fingerprint())}
        onClick={() =>
          void runAction(async () => {
            reset();
            setHardwarePending(props.kind === "openpgp" || props.kind === "fido2");
            if (useStored()) {
              await importCertificate(true);
              if (disposed) return;
            }
            const result = await unwrap(
              props.bridge.prepareDatabaseFactor({
                kind: props.kind,
                language: props.language,
                ...(props.enrollment && props.kind === "keyfile" ? { createFile: createFile() } : {}),
                ...(props.enrollment && props.kind === "openpgp"
                  ? { fingerprint: fingerprint(), includePublicCertificate: includeCertificate() }
                  : {}),
                ...(props.sourceToken ? { sourceToken: props.sourceToken } : {}),
                ...(props.recovery ? { previous: previous() } : {})
              })
            );
            if (disposed) {
              void props.bridge.cancelDatabaseFactor({ token: result.token });
              return;
            }
            setToken(result.token);
            props.onPrepared(result.token);
          })
        }
      >
        {props.text(props.kind === "fido2" ? "factorUseFido" : "factorPrepare")}
      </button>
      <Show when={prepared()}>
        <p class="field-hint">{props.text("factorReady")}</p>
      </Show>
      <Show when={hardwarePending()}>
        <StatusMessage level="info" active>
          {props.text(props.kind === "fido2" ? "factorFidoPending" : "factorTouch")}
        </StatusMessage>
      </Show>
      <Show when={cardScanIssue() !== "factorCertificateMissing" && cardScanIssue()}>
        {(issue) => <StatusMessage level="warning">{props.text(issue())}</StatusMessage>}
      </Show>
      <Show when={operation.error()}>
        {(code) => (
          <StatusMessage level={code() === "DB_FACTOR_CANCELLED" ? "info" : "error"}>
            {errorText(code(), props.text)}
          </StatusMessage>
        )}
      </Show>
    </fieldset>
  );
}
