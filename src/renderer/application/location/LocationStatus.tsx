import { Show } from "solid-js";
import { StatusMessage } from "../../status/Status";
import type { LocationStore } from "./store";
import { locationText } from "./text";
import type { Language } from "../../labels";
export function LocationStatus(props: { store: LocationStore; language: Language }) {
  const text = () => locationText(props.language);
  return (
    <>
      <Show when={props.store.preview() && !props.store.pending()}>
        <StatusMessage
          source="location-confirm"
          decision
          level="warning"
          actions={[
            {
              id: "cancel",
              label: text()("cancel"),
              disabled: props.store.busy(),
              run: () => void props.store.cancel()
            },
            {
              id: "switch",
              label: text()("confirm"),
              disabled: props.store.busy() || props.store.blocked(),
              run: () => void props.store.confirm()
            }
          ]}
        >
          {props.store.preview()!.databaseName
            ? text()("confirmDatabase", { name: props.store.preview()!.databaseName! })
            : text()("confirmLocation", {
                directory: props.store.preview()!.directory,
                kind: text()(props.store.preview()!.existing ? "existingProfile" : "newProfile")
              })}
        </StatusMessage>
      </Show>
      <Show when={props.store.busy()}>
        <StatusMessage source="location-busy" active level="info">
          {text()(props.store.pending() ? "restarting" : "opening")}
        </StatusMessage>
      </Show>
      <Show when={props.store.error() && !props.store.busy()}>
        <StatusMessage
          source="location-failed"
          active={Boolean(props.store.pending())}
          level="error"
          actions={[{ id: "retry", label: text()("retry"), run: () => void props.store.retry() }]}
        >
          {text()(
            props.store.error() === "LOCATION_WRITE_FAILED"
              ? "writeFailed"
              : props.store.pending()
                ? "pending"
                : props.store.error() === "LOCATION_DATABASE_PROFILE"
                  ? "databaseProfileRequired"
                  : props.store.error() === "LOCATION_CHANGED"
                    ? "changed"
                    : "switchFailed"
          )}
        </StatusMessage>
      </Show>
    </>
  );
}
