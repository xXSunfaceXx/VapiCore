import { Show, onMount } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { StatusMessage } from "../../status/Status";
import type { Language } from "../../labels";
import { createOperation, unwrap } from "../operation";
import { locationText } from "./text";
export function LocationRestart(props: { bridge: ProfileBridge; operationId: string; language: Language }) {
  const operation = createOperation();
  const text = () => locationText(props.language);
  const restart = () =>
    operation.runAction(async () => {
      await unwrap(props.bridge.completeProfileSwitch({ operationId: props.operationId }));
    });
  onMount(() => void restart());
  return (
    <Show
      when={operation.error()}
      fallback={
        <StatusMessage source="location-restarting" active level="info">
          {text()("restarting")}
        </StatusMessage>
      }
    >
      <StatusMessage
        source="location-restart-failed"
        active
        level="error"
        actions={[
          { id: "retry", label: text()("retry"), disabled: operation.busy(), run: () => void restart() }
        ]}
      >
        {text()("restartFailed")}
      </StatusMessage>
    </Show>
  );
}
