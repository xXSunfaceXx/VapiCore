import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { InstallationStore } from "./installation-store";
import type { UpdateText } from "./text";
import type { UpdateState } from "../../../shared/application/update-state-contract";

export function InstallationStatus(props: { store: InstallationStore; text: UpdateText }) {
  return (
    <>
      <Show when={props.store.busy()}>
        <StatusMessage source="update-installing" active level="info">
          {props.text("installing")}
        </StatusMessage>
      </Show>
      <Show when={props.store.unknown() && props.store.state().supported}>
        <StatusMessage
          source="update-install-unknown"
          active
          level="error"
          actions={[{ id: "update-status", label: props.text("reload"), run: () => void props.store.load() }]}
        >
          {props.text("installUncertain")}
        </StatusMessage>
      </Show>
      <Show when={!props.store.busy() && props.store.state().error}>
        <StatusMessage source="update-install-error" level="error">
          {props.text(
            props.store.state().profileClosed
              ? "installClosed"
              : props.store.state().error === "blocked"
                ? "installBlocked"
                : "installFailed"
          )}
        </StatusMessage>
      </Show>
    </>
  );
}

export function InstallationActions(props: {
  store: InstallationStore;
  update: UpdateState | null;
  text: UpdateText;
  disabled?: boolean;
}) {
  return (
    <>
      <Show
        when={props.store.state().profileClosed}
        fallback={
          <>
            <Show when={props.store.unknown() && props.store.state().supported}>
              <button type="button" onClick={() => void props.store.load()}>
                {props.text("reload")}
              </button>
            </Show>
            <Show
              when={
                !props.store.unknown() &&
                props.store.state().supported &&
                props.store.state().phase === "recovery-required"
              }
            >
              <button
                type="button"
                data-update-action="recover"
                disabled={props.disabled || props.store.busy()}
                onClick={() => void props.store.recover()}
              >
                {props.text("recover")}
              </button>
            </Show>
            <Show
              when={
                !props.store.unknown() &&
                props.store.state().supported &&
                props.update?.phase === "downloaded" &&
                props.store.state().phase !== "recovery-required"
              }
            >
              <button
                type="button"
                data-update-action="install"
                title={props.text("install")}
                disabled={props.disabled || props.store.busy()}
                onClick={() => {
                  const offerId = props.update?.offerId;
                  if (offerId) void props.store.install(offerId);
                }}
              >
                {props.text("install")}
              </button>
            </Show>
          </>
        }
      >
        <button type="button" data-update-action="exit" onClick={() => window.close()}>
          {props.text("exit")}
        </button>
      </Show>
    </>
  );
}
