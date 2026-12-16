import { Show, createEffect, createSignal, onCleanup } from "solid-js";
import type { TotpEnrollment } from "../../shared/totp-contract";
import type { WorkflowText } from "./text";
import { Icon } from "../components/Icon";
import { CopyButton } from "../components/CopyButton";

export function TotpSecret(props: {
  enrollment: TotpEnrollment;
  text: WorkflowText;
  busy: boolean;
  showLabelIcon?: boolean;
  onCopy: (confirm?: () => void) => void;
}) {
  const [image, setImage] = createSignal("");
  createEffect(() => {
    const enrollment = props.enrollment;
    let active = true;
    setImage("");
    onCleanup(() => {
      active = false;
    });
    void import("qrcode")
      .then((module) =>
        module.default.toDataURL(enrollment.uri, { margin: 2, width: 220, errorCorrectionLevel: "M" })
      )
      .then((value) => {
        if (active) setImage(value);
      })
      .catch(() => undefined);
  });
  return (
    <div class="totp-secret">
      <Show when={image()}>
        <img class="totp-qr" src={image()} alt={props.text("ui.totp.qrAlt")} />
      </Show>
      <label>
        <span class="security-field-label">
          <Show when={props.showLabelIcon !== false}>
            <Icon name="totpAuthenticator" />
          </Show>
          {props.text("ui.totp.secretLabel")}
        </span>
        <span class="totp-secret-field">
          <input
            name="totp-secret"
            readonly
            spellcheck={false}
            autocomplete="off"
            size={32}
            value={props.enrollment.secret}
            onFocus={(event) => event.currentTarget.select()}
          />
          <CopyButton
            class="totp-copy"
            data-totp-copy
            disabled={props.busy}
            title={props.text("totpCopySecret")}
            aria-label={props.text("totpCopySecret")}
            onCopy={props.onCopy}
          />
        </span>
      </label>
    </div>
  );
}
