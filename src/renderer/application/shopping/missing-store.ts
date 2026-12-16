import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  ShoppingMissingCommand,
  ShoppingMissingProgress,
  ShoppingMissingRow,
  ShoppingMissingResult
} from "../../../shared/application/shopping-missing-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

export function createShoppingMissingStore(bridge: ProfileBridge, refreshShopping: () => Promise<void>) {
  const read = createOperation();
  const write = createOperation();
  const [rows, setRows] = createSignal<ShoppingMissingRow[] | null>(null);
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  const [pending, setPending] = createSignal<ShoppingMissingCommand | null>(null);
  const [result, setResult] = createSignal<ShoppingMissingResult | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [progress, setProgress] = createSignal<ShoppingMissingProgress | null>(null);
  type Scan = { requestId: string; timer?: ReturnType<typeof setTimeout> };
  let activeScan: Scan | null = null;
  let disposed = false;
  const stopPolling = (scan: Scan) => {
    clearTimeout(scan.timer);
    if (activeScan === scan) activeScan = null;
  };
  const poll = async (scan: Scan) => {
    if (disposed || activeScan !== scan) return;
    try {
      const next = await unwrap(bridge.getShoppingMissingProgress({ requestId: scan.requestId }));
      if (
        !disposed &&
        activeScan === scan &&
        next?.requestId === scan.requestId &&
        next.total > 0 &&
        next.completed < next.total &&
        next.completed >= (progress()?.completed ?? 0)
      )
        setProgress(next);
    } catch {
      // The scan response remains authoritative. A progress read cannot repeat or fail the scan.
    }
    if (!disposed && activeScan === scan) scan.timer = setTimeout(() => void poll(scan), 250);
  };
  onCleanup(() => {
    disposed = true;
    const scan = activeScan;
    if (scan) {
      stopPolling(scan);
      void bridge.cancelShoppingMissingScan({ requestId: scan.requestId }).catch(() => {});
    }
  });
  const blocked = () => write.busy() || pending() !== null;
  const ready = () =>
    !blocked() && !read.busy() && !read.error() && !write.error() && !refreshFailed() && selected().size > 0;
  const refresh = async () => {
    setRefreshFailed(false);
    try {
      await refreshShopping();
    } catch {
      if (!disposed) setRefreshFailed(true);
    }
  };
  const load = async () => {
    if (disposed || blocked() || read.busy()) return;
    write.clearError();
    setResult(null);
    await read.runAction(async () => {
      const scan: Scan = { requestId: crypto.randomUUID() };
      activeScan = scan;
      setProgress(null);
      scan.timer = setTimeout(() => void poll(scan), 0);
      try {
        const next = await unwrap(bridge.scanMissingShoppingFlavors({ requestId: scan.requestId }));
        if (disposed || activeScan !== scan) return;
        setRows(next);
        setSelected(new Set(next.map((row) => row.id)));
      } finally {
        stopPolling(scan);
        if (!disposed) setProgress(null);
      }
    });
  };
  const execute = async (command: ShoppingMissingCommand) => {
    setPending(command);
    try {
      const next = await unwrap(bridge.addMissingShoppingFlavors(command));
      if (disposed) return;
      const added = new Set(command.targets.map((target) => target.id));
      setPending(null);
      setResult(next);
      setRows((previous) => previous?.filter((row) => !added.has(row.id)) ?? null);
      setSelected(new Set<string>());
    } catch (error) {
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) setPending(null);
      throw error;
    }
    await refresh();
  };
  return {
    rows,
    selected,
    pending,
    result,
    refreshFailed,
    ready,
    blocked,
    loading: read.busy,
    progress,
    readError: read.error,
    busy: write.busy,
    error: write.error,
    load,
    refresh: () => write.runAction(refresh),
    select: (ids: ReadonlySet<string>) => {
      if (blocked() || read.busy()) return;
      setSelected(new Set((rows() ?? []).filter((row) => ids.has(row.id)).map((row) => row.id)));
    },
    add: async () => {
      if (!ready()) return;
      const targets = (rows() ?? [])
        .filter((row) => selected().has(row.id))
        .map(({ id, revision }) => ({ id, revision }));
      await write.runAction(() => execute({ operationId: crypto.randomUUID(), targets }));
    },
    retry: async () => {
      const command = pending();
      if (command) await write.runAction(() => execute(command));
    }
  };
}
