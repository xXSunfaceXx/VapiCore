import { createEffect, Show, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import type { QrExportPreview } from "../../../shared/application/recipe-qr-contract";
import {
  createPointerFeedback,
  pointerFeedbackPosition,
  PointerFeedback
} from "../../components/PointerFeedback";

export function RecipeQrCopyButton(props: {
  preview: QrExportPreview;
  disabled: boolean;
  copied: boolean;
  label: string;
  copiedLabel: string;
  mount: () => HTMLElement;
  onCopy: () => void;
}) {
  let anchor: JSX.CSSProperties | undefined;
  const feedback = createPointerFeedback();
  createEffect(() => {
    if (props.copied && anchor) feedback.show(anchor);
    else feedback.clear();
  });
  return (
    <>
      <button
        type="button"
        class="recipe-qr-image"
        data-qr-copy
        disabled={props.disabled}
        title={props.label}
        aria-label={props.label}
        onClick={(event) => {
          anchor = pointerFeedbackPosition(event);
          props.onCopy();
        }}
      >
        <img src={props.preview.dataUrl} alt={props.preview.name} />
      </button>
      <Show when={feedback.position()}>
        <Portal mount={props.mount()}>
          <PointerFeedback kind="qr-copy" position={feedback.position()} label={props.copiedLabel} />
        </Portal>
      </Show>
    </>
  );
}
