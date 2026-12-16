import { createEffect, createSignal, onCleanup, onMount, untrack } from "solid-js";
import type { WorkspaceChange } from "../../shared/application/workspace-window-contract";

/** Reads may refresh job status immediately, while data refreshes wait for local drafts and writes. */
export function createWorkspaceRefresh(options: {
  subscribe: (receive: (change: WorkspaceChange) => void) => (() => void) | undefined;
  blocked: () => boolean;
  network: () => Promise<void>;
  refresh: (
    kinds: ReadonlySet<WorkspaceChange["kind"]>,
    revision: number,
    active: () => boolean
  ) => Promise<void>;
}) {
  const [revision, setRevision] = createSignal(0);
  const [running, setRunning] = createSignal(false);
  const kinds = new Set<WorkspaceChange["kind"]>();
  let applied = 0;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  onMount(() => {
    const detach = options.subscribe((change) => {
      if (disposed || change.kind === "profile") return;
      if (change.kind === "network") {
        void options.network();
        return;
      }
      kinds.add(change.kind);
      setRevision((current) => Math.max(current + 1, change.revision));
    });
    onCleanup(() => detach?.());
  });
  createEffect(() => {
    const next = revision();
    if (disposed || next <= applied || running() || options.blocked()) return;
    untrack(() => {
      applied = next;
      const pending = new Set(kinds);
      kinds.clear();
      setRunning(true);
      void options
        .refresh(pending, next, () => !disposed)
        .finally(() => {
          if (!disposed) setRunning(false);
        });
    });
  });
}
