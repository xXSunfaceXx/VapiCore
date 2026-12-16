import { onMount, onCleanup, Show, createEffect } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../../shared/application/profile-contract";
import type { BackupRestart } from "../../../shared/application/backup-contract";
import { StatusMessage } from "../../status/Status";
import { createOperation, unwrap } from "../operation";
import type { BackupText } from "./text";
export function RestoreWorkspace(props: {
  bridge: ProfileBridge;
  state: BackupRestart;
  text: BackupText;
  onStatus: (status: ProfileStatus) => void;
  onCritical: (critical: boolean) => void;
  onRestored: (cleanup: boolean) => void;
}) {
  const operation = createOperation();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    props.onCritical(false);
  });
  createEffect(() => props.onCritical(operation.busy()));
  const complete = () =>
    operation.runAction(async () => {
      const result = await unwrap(
        props.bridge.completeBackupRestore({ operationId: props.state.operationId })
      );
      if (!disposed) {
        props.onRestored(props.state.cleanupRequired);
        props.onStatus(result);
      }
    });
  onMount(() => void complete());
  return (
    <Show
      when={operation.error()}
      fallback={
        <StatusMessage source="backup-restarting" active level="info">
          {props.text("restarting")}
        </StatusMessage>
      }
    >
      <StatusMessage
        source="backup-restart-error"
        active
        level="error"
        actions={[
          { id: "retry", label: props.text("retry"), disabled: operation.busy(), run: () => void complete() }
        ]}
      >
        {props.text("failed")}
      </StatusMessage>
    </Show>
  );
}
