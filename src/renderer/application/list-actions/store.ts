import { createSignal } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  ListActionSelection,
  ListAction,
  ListActionCommand,
  ListActionResult
} from "../../../shared/application/list-actions-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
type Request = { selection: ListActionSelection; action: ListAction };
export function createListActionStore(
  bridge: ProfileBridge,
  refreshLists: (result: ListActionResult) => Promise<void>,
  blocked: () => boolean
) {
  const operation = createOperation();
  const [request, setRequest] = createSignal<Request | null>(null);
  const [confirmation, setConfirmation] = createSignal<ListActionCommand | null>(null);
  const [confirmationName, setConfirmationName] = createSignal("");
  const [pending, setPending] = createSignal<ListActionCommand | null>(null);
  const [result, setResult] = createSignal<ListActionResult | null>(null);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const active = () => operation.busy() || request() !== null || pending() !== null || refreshFailed();
  const refresh = async () => {
    const saved = result();
    if (!saved) return;
    setRefreshFailed(false);
    try {
      await refreshLists(saved);
    } catch {
      setRefreshFailed(true);
    }
  };
  const execute = async (command: ListActionCommand) => {
    setPending(command);
    try {
      const saved = await unwrap(bridge.applyListAction(command));
      setPending(null);
      setConfirmation(null);
      setRequest(null);
      setResult(saved);
      await refresh();
    } catch (error) {
      if (error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setConfirmation(null);
      }
      throw error;
    }
  };
  const prepare = async () => {
    const current = request();
    if (!current) return;
    const selection = current.selection;
    let targets: ListActionCommand["targets"];
    if (selection.group === "shopping" || selection.group === "liquids") {
      const listed =
        selection.group === "liquids"
          ? await unwrap(bridge.listLiquids())
          : await unwrap(bridge.listShopping());
      const rows = new Map(listed.map((row) => [row.id, row]));
      targets = selection.ids.map((id) => {
        const row = rows.get(id);
        if (!row) throw new ApplicationError("WRITE_CONFLICT");
        return { id, revision: row.row_revision };
      });
    } else {
      const context = await unwrap(bridge.getMetadataContext({ group: selection.group, ids: selection.ids }));
      setConfirmationName(context.targets[0]?.name ?? "");
      targets = context.targets.map(({ id, revision }) => ({ id, revision }));
    }
    const command: ListActionCommand = {
      operationId: crypto.randomUUID(),
      action: current.action,
      group: current.selection.group,
      targets
    };
    if (current.action === "delete" || current.action === "empty-stock") setConfirmation(command);
    else await execute(command);
  };
  return {
    active,
    pending,
    confirmation,
    confirmationName,
    request,
    result,
    refreshFailed,
    busy: operation.busy,
    error: operation.error,
    start: async (selection: ListActionSelection, action: ListAction) => {
      if (active() || blocked()) return;
      setRequest({ selection: { group: selection.group, ids: [...selection.ids] }, action });
      setConfirmationName("");
      setResult(null);
      await operation.runAction(prepare);
    },
    confirm: () =>
      operation.runAction(async () => {
        if (confirmation()) await execute(confirmation()!);
      }),
    retry: () =>
      operation.runAction(async () => {
        if (pending()) await execute(pending()!);
        else await prepare();
      }),
    cancel: () => {
      if (operation.busy() || pending()) return;
      setRequest(null);
      setConfirmation(null);
      operation.clearError();
    },
    refresh: () => operation.runAction(refresh)
  };
}
export type ListActionStore = ReturnType<typeof createListActionStore>;
