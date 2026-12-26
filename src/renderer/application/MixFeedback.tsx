import { createSignal, onCleanup, Show } from "solid-js";
import type { createDrawerState } from "../drawer-state";
import { formatCalculation } from "../format-number";
import type { Language } from "../labels";
import { StatusMessage } from "../status/Status";
import type { WorkflowText } from "./text";
import type { WorkspacePanel } from "./workspace-panel";

type MixingPanel = Extract<WorkspacePanel, { kind: "production" | "premix-mix" }>;
type MixReceipt = { kind: MixingPanel["kind"]; amount: number; refreshFailed: boolean };

/** Once a mix is confirmed the only repeatable operation is reloading the lists. */
export function createMixFeedback(
  drawer: Pick<ReturnType<typeof createDrawerState<WorkspacePanel>>, "current" | "close">,
  refreshLists: () => Promise<void>
) {
  const [receipt, setReceipt] = createSignal<MixReceipt>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const refresh = async (kind: MixReceipt["kind"], amount: number) => {
    const next = { kind, amount, refreshFailed: false };
    setReceipt(next);
    try {
      await refreshLists();
    } catch {
      if (!disposed && receipt() === next) setReceipt({ ...next, refreshFailed: true });
    }
  };
  return {
    receipt,
    finish(panel: MixingPanel, amount: number) {
      if (disposed) return;
      if (drawer.current() === panel) drawer.close();
      void refresh(panel.kind, amount);
    },
    retry(failed: MixReceipt) {
      if (!disposed && failed.refreshFailed && receipt() === failed) void refresh(failed.kind, failed.amount);
    }
  };
}

export function MixStatus(props: {
  feedback: ReturnType<typeof createMixFeedback>;
  busy: boolean;
  language: Language;
  workflow: WorkflowText;
}) {
  return (
    <Show when={props.feedback.receipt()} keyed>
      {(receipt) => (
        <StatusMessage
          level={receipt.refreshFailed ? "warning" : "success"}
          source={receipt.kind === "production" ? "production-result" : "premix-result"}
          actions={
            receipt.refreshFailed
              ? [
                  {
                    id: "refresh",
                    label: props.workflow("refresh"),
                    run: () => props.feedback.retry(receipt),
                    disabled: props.busy
                  }
                ]
              : undefined
          }
        >
          {receipt.refreshFailed
            ? props.workflow("metadataRefreshFailed")
            : props.workflow(
                receipt.kind === "production" ? "ui.recipeMix.completed" : "ui.premixMix.completed",
                { amount: formatCalculation(receipt.amount, props.language) }
              )}
        </StatusMessage>
      )}
    </Show>
  );
}
