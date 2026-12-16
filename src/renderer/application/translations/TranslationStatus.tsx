import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { TranslationStore } from "./store";
import type { TranslationText } from "./text";
import { errorText, type WorkflowText } from "../text";
export function TranslationStatus(props: {
  store: TranslationStore;
  text: TranslationText;
  workflow: WorkflowText;
  quietLoading?: boolean;
}) {
  const entry = () => {
    const request = props.store.confirmation();
    return request?.kind === "import" ? request.preview.entry : request?.entry;
  };
  const description = () => {
    const request = props.store.confirmation();
    return props.text(
      request?.kind === "remove"
        ? "ui.translations.confirmRemove"
        : request?.preview.previousRevision
          ? "ui.translations.confirmReplace"
          : "ui.translations.confirmImport",
      { name: entry()?.pack.name ?? "", language: entry()?.pack.language ?? "" }
    );
  };
  const failure = () => {
    const code = props.store.error();
    if (!props.store.loaded() && code === "PROFILE_OPERATION_FAILED")
      return props.text("ui.translations.loadFailed");
    const keys = {
      TRANSLATION_INVALID: "ui.translations.invalid",
      TRANSLATION_IO: "ui.translations.io",
      TRANSLATION_LIMIT: "ui.translations.limit",
      TRANSLATION_CONFLICT: "ui.translations.conflict",
      TRANSLATION_EXPIRED: "ui.translations.conflict",
      TRANSLATION_BUSY: "ui.translations.busy",
      TRANSLATION_UNAVAILABLE: "ui.translations.loadFailed"
    } as const;
    return code && code in keys
      ? props.text(keys[code as keyof typeof keys])
      : code
        ? errorText(code, props.workflow)
        : "";
  };
  return (
    <>
      <Show when={props.store.confirmation() && !props.store.pending()}>
        <StatusMessage
          level="warning"
          source="translation-confirm"
          decision
          actions={[
            {
              id: "cancel",
              label: props.workflow("ui.actions.cancel"),
              disabled: props.store.busy(),
              run: () => void props.store.cancel()
            },
            {
              id: "confirm",
              label: props.workflow("ui.actions.apply"),
              danger: props.store.confirmation()?.kind === "remove",
              disabled: props.store.busy(),
              run: () => void props.store.confirm()
            }
          ]}
        >
          {description()}
          {entry()?.missing ? " " + props.text("ui.translations.missing", { count: entry()!.missing }) : ""}
          {entry()?.outdated ? " " + props.text("ui.translations.outdated") : ""}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy() && !props.quietLoading}>
        <StatusMessage source="translation-loading" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error()}>
        <StatusMessage
          level="error"
          source="translation-error"
          active={Boolean(props.store.pending())}
          actions={[
            {
              id: "retry",
              label: props.text("ui.translations.retry"),
              disabled: props.store.busy(),
              run: () => void props.store.retry()
            }
          ]}
        >
          {failure()}
        </StatusMessage>
      </Show>
      <Show when={props.store.pending() && !props.store.busy()}>
        <StatusMessage level="warning" source="translation-pending" active>
          {props.workflow("metadataPending")}
        </StatusMessage>
      </Show>
      <Show when={props.store.saved() && !props.store.error()}>
        <StatusMessage level="success" source="translation-saved">
          {props.text(`ui.translations.${props.store.saved()!}`)}
        </StatusMessage>
      </Show>
      <Show when={props.store.data().invalidFiles > 0}>
        <StatusMessage level="warning" source="translation-invalid">
          {props.text("ui.translations.invalidFiles", { count: props.store.data().invalidFiles })}
        </StatusMessage>
      </Show>
    </>
  );
}
